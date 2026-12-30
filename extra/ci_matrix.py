"""Generate GitHub Actions matrices from the release layouts and existing PIO aliases."""
import argparse
import configparser
import json
import re

from release_check import PRO, ROOT, TARGETS

CHIPS = {0: 'esp32', 9: 'esp32s3'}


def name(value):
    if not re.fullmatch(r'[A-Za-z0-9_-]+', value):
        raise ValueError(f'Invalid CI identifier {value!r}')
    return value


def matrices(root=ROOT, targets=TARGETS, *, all_profiles=False):
    project = configparser.ConfigParser(interpolation=None)
    aliases = configparser.ConfigParser(interpolation=None)
    project.read_string((root/'platformio.ini').read_text(encoding='utf8'))
    aliases.read_string((root/'ci_envs.ini').read_text(encoding='utf8'))
    if 'ci_envs.ini' not in project['platformio']['extra_configs'].split():
        raise ValueError('PlatformIO does not load the CI aliases')

    # Build canonical parents once. Legacy aliases may add board-specific
    # post-build hooks which must not run as part of release packaging.
    parents = set()
    for alias in aliases.sections():
        if not alias.startswith('env:'):
            continue
        parent = aliases[alias]['extends']
        if not parent.startswith('env:') or parent not in project:
            raise ValueError(f'Invalid CI parent of {alias}')
        parents.add(name(parent[4:]))

    release = []
    chips = set()
    for env, (chip_id, flash, boot, layout) in targets.items():
        section = 'env:' + name(env)
        if section not in project:
            raise ValueError(f'Unknown environment {env}')
        if env not in parents:
            # Non-release variants such as Lite still get a compilation check.
            continue
        chip = CHIPS[chip_id]
        if chip in chips:
            raise ValueError('Conflicting release artifact names for ' + chip)
        chips.add(chip)
        csv = f'extra/{name(layout)}.csv'
        if project[section]['board_build.partitions'] != csv or not (root/csv).is_file():
            raise ValueError(f'Partition layout mismatch for {env}')
        if type(flash) is not int or flash <= 0 or type(boot) is not int or not 0 <= boot < 0x8000:
            raise ValueError(f'Invalid flash size or boot offset for {env}')
        release.append(dict(env=env, chip=chip, flash=flash, boot_offset=hex(boot), partitions=csv))
    compatible = sorted(parents.symmetric_difference(targets))
    if all_profiles:
        profiles = {name(section[4:]) for config in (project, aliases)
                    for section in config if section.startswith('env:')}
        compatible = sorted(profiles - {row['env'] for row in release})
    if not compatible or PRO not in parents or PRO not in targets or chips != set(CHIPS.values()):
        raise ValueError('Missing compatibility profiles or release targets')
    return {'build': {'include': release}, 'compatibility': {'env': compatible}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--github-output', action='store_true', help='print one NAME=JSON line per matrix')
    parser.add_argument('--all-profiles', action='store_true', help='also compile debug and factory profiles')
    args = parser.parse_args()
    result = matrices(all_profiles=args.all_profiles)
    if args.github_output:
        for key, matrix in result.items():
            print(key + '=' + json.dumps(matrix, separators=(',', ':')))
        print('pro=' + name(PRO))
    else:
        print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
