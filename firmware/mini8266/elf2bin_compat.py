"""Use a project-local copy of the Arduino 3.1.2 converter on Python 3.12+."""
from pathlib import Path

Import("env")


def fix_converter():
    # The Arduino framework registers ElfToBin during its build script. A post
    # script sees the complete command, including the board's flash and gzip flags.
    builder = env["BUILDERS"].get("ElfToBin")
    if builder is None:  # e.g. platformio run -t nobuild
        return
    framework = env.PioPlatform().get_package_dir("framework-arduinoespressif8266")
    source = Path(framework) / "tools" / "elf2bin.py"
    original = source.read_text(encoding="utf-8")
    # The trailing empty field matters to get_elf_entry(). Keep re.split's
    # whitespace semantics and correct only the Python spelling of its pattern.
    fixed = original.replace(r"re.split('\s+', line)", r"re.split(r'\s+', line)")
    if fixed == original:  # already corrected upstream
        return
    local = Path(env.subst("$BUILD_DIR")) / "compat" / "elf2bin.py"
    local.parent.mkdir(parents=True, exist_ok=True)
    if not local.exists() or local.read_text(encoding="utf-8") != fixed:
        local.write_text(fixed, encoding="utf-8")

    action = builder.action
    if str(source) not in action.cmd_list:
        raise RuntimeError("Unexpected Arduino ElfToBin command, check the framework version")
    action.cmd_list = action.cmd_list.replace(str(source), str(local))
    env.Depends("$BUILD_DIR/${PROGNAME}.bin", str(local))


fix_converter()
