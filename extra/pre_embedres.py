#!/bin/env python

#from subprocess import check_output, CalledProcessError
import platform
import os.path
import subprocess
Import("env")

import hashlib
import io
from pathlib import Path
import tempfile
try:
    from zopfli.gzip import compress
    print("found Zopfli compressor, good!")
except:
    import gzip
    def compress(data):
        return gzip.compress(data,mtime=0)
    print("Using gzip compressor, try to install python zopfli module for better compression")

#print("************** Current CLI targets", COMMAND_LINE_TARGETS)
#print("************** Current Build targets", BUILD_TARGETS)

outdir='embed/'
jsdir = 'resources/html/js/'
cssdir = 'resources/html/css/'
in_gz_files = ["resources/html/index.html", jsdir + "ui.json", jsdir + "ui.i18n.json", jsdir + "infrmr.js",
    cssdir + "style.css", cssdir + "style_dark.css", cssdir + "style_light.css",
]
#combine_js_files = [jsdir + "firelamp.js", jsdir + "drawing.js"]
static_files = [
    # libs
    jsdir + "lodash.js.gz", cssdir + "pure.css.gz",
    # embui
    jsdir + "embui.js.gz",  jsdir + "ui_embui.json.gz", jsdir + "ui_embui.i18n.json.gz",
    jsdir + "ui_embui.lang.json.gz", jsdir + "tz.json.gz",
    # styles and images
    cssdir + "menu.jpg", cssdir + "menu-dark.webp", cssdir + "menu-light.webp",
    cssdir + "wp_dark.svg.gz", cssdir + "wp_light.svg.gz", 
    cssdir + "android-chrome-192x192.webp", cssdir + "android-chrome-512x512.webp"
]

def set_compressor():
    cmd = "where" if platform.system() == "Windows" else "which"
    try:
        subprocess.check_output([cmd, 'zopfli'])
        compressor='zopfli'
        print("found external Zopfli compressor, good!")
    except:
        compressor='internal'

def print_hdr_data(filepath, f_hndlr):
    flat_name = filepath
    #flat_name = outdir + os.path.basename(filepath)
    # replace special characters with underscore
    chars = ".#-/"
    for c in chars:
        flat_name = flat_name.replace(c, "_")
    #f_hndlr.write("#define BLOB_LEN_%s %d\n" % (flat_name, len(gz)))
    # shorten symbol name
    short_name = flat_name.replace("resources_html_js", "jsdir")
    short_name = short_name.replace("resources_html_css", "cssdir")
    f_hndlr.write("extern const uint8_t %s_start[] asm(\"_binary_%s_start\");\n" % (short_name, flat_name))
    f_hndlr.write("extern const uint8_t %s_end[] asm(\"_binary_%s_end\");\n" % (short_name, flat_name))

def publish(path, data):
    # PlatformIO can start three profiles against the same project.
    # Never truncate a resource that objcopy in another build may be reading.
    dest = Path(path)
    if dest.is_file() and dest.read_bytes() == data:
        return
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as temp:
        temp.write(data)
    try:
        os.replace(temp.name, dest)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def embed_resources():
    Path(outdir).mkdir(exist_ok=True)
    header = io.StringIO()
    identity = hashlib.sha256()
    for src in in_gz_files:
        data = compress(Path(src).read_bytes())
        dest = outdir + os.path.basename(src) + '.gz'
        publish(dest, data)
        identity.update(data)
        print_hdr_data(dest, header)
    for src in static_files:
        identity.update(Path(src).read_bytes())
        print_hdr_data(src, header)
    tag = identity.hexdigest()[:16]
    publish(outdir + 'embed.h', (f'static const char __BUILD_TSTAMP[] = "{tag}";\n' + header.getvalue()).encode())


embed_resources()

# ESPAsyncWebServer transparently serves *.js.gz for requests to *.js.
if any(target in ("buildfs", "uploadfs", "uploadfsota") for target in COMMAND_LINE_TARGETS):
    import sys
    sys.path.insert(0, str(Path("extra").resolve()))
    from fs_assets import stage
    stage(env)
