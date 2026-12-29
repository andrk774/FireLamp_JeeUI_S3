  // Generated table maps a country to byte offsets in the uncompressed APK asset.
  const regions=REGIONS;
  let loadedCode=null, loadedRows=[];
  function load(code) {
    if (code===loadedCode) return loadedRows;
    if (!Object.prototype.hasOwnProperty.call(regions,code)) return [];
    const [offset,size]=regions[code];
    const raw=root.Native.cityRows(offset,size);
    if (!raw) return [];
    const rows=raw.trimEnd().split('\n');
    if (!code) rows.sort((a,b)=>parseInt(a,10)-parseInt(b,10));
    loadedRows=rows.map(line=>parse(line.slice(line.indexOf('|')+1)));
    loadedCode=code;
    return loadedRows;
  }
