"""Check OTA, filesystem size and partition boundaries before packaging."""
import csv
from pathlib import Path
import sys

def inspect(table, build, capacity):
    partitions = {}
    end = 0
    for row in csv.reader(Path(table).read_text().splitlines(),skipinitialspace=True):
        if not row or row[0].strip().startswith('#'): continue
        name,kind,subtype,offset,size = (x.strip() for x in row[:5])
        start,length = int(offset,0),int(size,0)
        if start < end or length <= 0 or start+length > capacity or name in partitions:
            raise ValueError(f"Invalid partition {name}")
        partitions[name] = length
        end = start+length
    for image, slots in [('firmware.bin',['app0','app1']),('littlefs.bin',['spiffs'])]:
        used=(Path(build)/image).stat().st_size
        for slot in slots:
            free = partitions[slot]-used
            print(f'{slot}: {used} bytes / {partitions[slot]}, free {free} bytes ({free/partitions[slot]:.1%})')
            if used == 0 or free < 0: raise ValueError(f"Invalid {image} size for {slot}")

if __name__ == '__main__':
    inspect(sys.argv[1],sys.argv[2],int(sys.argv[3])*1024*1024)
