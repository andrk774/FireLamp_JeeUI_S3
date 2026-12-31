from pathlib import Path as P
root=P(__file__).resolve().parents[1]
assets=root/'app/src/main/assets'
content=(assets/'index.html').read_text()
for name in ['style','radio']:
    content=content.replace(f'<link rel="stylesheet" href="{name}.css">','<style>'+(assets/(name+'.css')).read_text()+'</style>')
for name in ['device','visuals','radio-cities','radio-directory','radio-spectrum','radio-phone','radio','pocket','ir','wiring','groups','jsqr','assistance','routines','motion','chroma','framebook','signage','pixel-games','workshop','discovery','guide','transfer','welcome','personas','house-view','household','mini','app']:
    content=content.replace(f'<script src="{name}.js"></script>','<script>'+(assets/(name+'.js')).read_text()+'</script>')
(root/'build').mkdir(exist_ok=True)
(root/'build'/'FireLamp-Remote-demo.html').write_text(content)
