"""Build LittleFS from a temporary copy. No modification of the editable data tree."""
from pathlib import Path
import gzip
from tempfile import TemporaryDirectory


def prepare(source, target):
    for item in source.rglob('*'):
        if not item.is_file():
            continue
        dest=target/item.relative_to(source)
        dest.parent.mkdir(parents=True,exist_ok=True)
        if item.suffix=='.js' and item.with_suffix('.js.gz').exists():
            raise ValueError(f'Conflicting UI sources: {item} and {item}.gz')
        if item.suffix=='.js' and item.stat().st_size>=8192:
            dest.with_suffix('.js.gz').write_bytes(gzip.compress(item.read_bytes(),mtime=0))
        else:
            dest.write_bytes(item.read_bytes())


def stage(env):
    folder=TemporaryDirectory(prefix='firelamp-fs-')
    target=Path(folder.name)
    prepare(Path(env.subst('$PROJECT_DATA_DIR')),target)
    # Keep the staging tree alive until SCons finishes executing its targets.
    env.Replace(PROJECT_DATA_DIR=str(target), FIRELAMP_FS_TEMP=folder)
