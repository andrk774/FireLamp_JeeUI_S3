"""Conservative *example* pins for the two boards used by the offline atlas.

Do not substitute these choices for runtime reserve checks or a board pinout.
Exclude native USB, UART0, strapping, memory and board-specific internal pins.
"""
PROFILES = {
    # S3 N16R8. 19/20 USB, 22..25 absent, 26..37 memory, 38/48 onboard LEDs.
    's3': set(range(1,19)) - {3} | {21,39,40,41,42,47},
    # WROOM without PSRAM. No 6..11, 20, 24, 28..31, 37/38. D1 mini uses 35.
    'classic': {4,13,14,16,17,18,19,21,22,23,25,26,27,32,33,34,36,39},
}
INPUTS = {'S / OUT','HX1838 S','Кнопка SW','Энкодер A','Энкодер B',
          'Контакт 1','SW','A / CLK','B / DT','SD / DOUT','RX платы ← TX'}


def validate(profile, name, rows):
    assigned = {}
    for pin,signal in rows:
        if not pin.startswith('GPIO '):
            continue
        number = int(pin[5:])
        if number not in PROFILES[profile]:
            raise ValueError(f'{profile} {name} · {pin} недоступен или зарезервирован')
        if profile == 'classic' and number >= 34 and signal not in INPUTS:
            raise ValueError(f'{name} · {pin} только для ввода')
        if number in assigned:
            raise ValueError(f'{name} · {pin} используется дважды, {signal} и {assigned[number]}')
        assigned[number] = signal
    if not assigned:
        raise ValueError(f'{name} · нет выводов GPIO')
