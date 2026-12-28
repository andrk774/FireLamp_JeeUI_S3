"""Prepare an unsigned release manifest from release_check.py output, without signing or sending."""
import argparse
import json
from pathlib import Path

from update import MIB, digest, read, require, version


def build(report, ui, firmware, partitions, tag, ui_version, channel, changes, secure):
    require(version(tag)==version(ui_version), 'Версии интерфейса и приложения различаются')
    require(digest(firmware)==report['app_sha256'] and len(firmware)==report['application'] and
            digest(partitions)==report['layout_sha256'], 'Выполните release_check для итоговых файлов')
    out={key:report[key] for key in ('env','application','flash','layout_sha256','app_sha256')}
    out.update(schema=1,version=tag,ui_version=ui_version,channel=channel,changes=changes,
               secure_boot_v2=secure,ui_sha256=digest(ui))
    return out


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for key in ('report','firmware','ui','layout','output'):
        cli.add_argument(key,type=Path)
    cli.add_argument('--version',required=True)
    cli.add_argument('--ui-version',required=True)
    cli.add_argument('--channel',choices=['stable','test'],default='test')
    cli.add_argument('--change',action='append',required=True)
    cli.add_argument('--secure-boot-v2',action='store_true')
    a=cli.parse_args()
    try:
        meta=build(json.loads(read(a.report,MIB)),read(a.ui,16*MIB),read(a.firmware,4*MIB),
                   read(a.layout,65536),a.version,a.ui_version,a.channel,a.change,a.secure_boot_v2)
        with a.output.open('x',encoding='utf8') as out:
            json.dump(meta,out,sort_keys=True,indent=2,ensure_ascii=False)
            out.write('\n')
        print('Подготовлен неподписанный манифест',a.output)
    except (OSError,KeyError,ValueError,TypeError) as exc:
        cli.exit(2,str(exc)+'\n')
