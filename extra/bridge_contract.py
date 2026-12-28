"""Read-only LAN checks for the documented FireLamp HTTP and WLED responses."""
import argparse
import json

from fleet import local, request

PATHS=('/state','/catalog','/bridge/info','/json/state','/json/eff','/json/pal','/json/info','/json/si','/json')


def verify(pages):
    def require(ok, reason):
        if not ok:
            raise ValueError(reason)

    def integer(value, upper):
        return type(value) is int and 0<=value<=upper

    state, catalog, meta, wled, effects, palettes, info, short, full=(pages[p] for p in PATHS)
    for name,data in (('state',state),('bridge',meta),('wled',wled),('info',info),('si',short),('json',full)):
        require(isinstance(data,dict),name+' object')
    require(type(state.get('pwr')) is bool,'pwr')
    require(integer(state.get('brtscale'),65535),'brtscale')
    require(integer(state.get('bright'),state['brtscale']),'bright')
    require(integer(state.get('engine_bri'),255),'engine_bri')
    require(integer(state.get('effect'),65535),'effect')
    require(isinstance(catalog,list),'catalog list')
    ids=set()
    for item in catalog:
        require(isinstance(item,dict) and isinstance(item.get('name'),str),'catalog name')
        require(integer(item.get('id'),65535) and item['id'] not in ids,'catalog id')
        ids.add(item['id'])
        require(type(item.get('favorite')) is bool,'catalog favorite')
    require(meta.get('segments') in (1,2) and isinstance(meta.get('writes'),list),'segments and writes')
    require(all(k in meta['writes'] for k in ('on','bri','seg.fx')),'supported commands')
    require(info.get('ver')==meta.get('compat') and isinstance(meta.get('compat'),str),'WLED version')
    for key,items in [('fxcount',effects),('palcount',palettes)]:
        require(isinstance(items,list) and len(items)==info.get(key),'WLED '+key)
        require(all(isinstance(v,str) for v in items),'WLED labels')
    require(full.get('effects')==effects and full.get('palettes')==palettes,'WLED lists')
    for page in (full,short):
        require(isinstance(page.get('info'),dict) and isinstance(page.get('state'),dict),'WLED sections')
    for data in (wled,short['state'],full['state']):
        require(type(data.get('on')) is bool and integer(data.get('bri'),255),'WLED power or level')
        seg=data.get('seg')
        require(isinstance(seg,list) and 1<=len(seg)<=meta['segments'],'WLED active segments')
        if 'rev' in meta['writes']:
            require(integer(data.get('rev'),2**32-1),'WLED revision')
        for i,s in enumerate(seg):
            require(isinstance(s,dict) and s.get('id')==i,'WLED segment id')
            require(integer(s.get('fx'),2 if len(seg)==2 else len(effects)-1),'WLED effect')
            rgb=s.get('col')
            require(isinstance(rgb,list) and rgb and isinstance(rgb[0],list) and len(rgb[0])==3 and
                    all(integer(c,255) for c in rgb[0]),'WLED RGB')
    return dict(paths=len(PATHS),effects=len(effects),palettes=len(palettes),segments=meta['segments'])


def collect(ip,fetch=request):
    return verify({key:json.loads(fetch(local(ip),key)) for key in PATHS})


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('lamp',type=local)
    p.add_argument('--read',action='store_true')
    a=p.parse_args()
    print(json.dumps(collect(a.lamp) if a.read else {'plannedGET':PATHS}))
