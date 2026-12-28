"""Interact only with a local FireLamp Pro USB CDC port selected by the operator."""
import argparse
from getpass import getpass
import json
import time

def send(port, **args):
    line=json.dumps(args,ensure_ascii=False,separators=(',', ':')).encode()
    if len(line)>380:
        raise ValueError('Command too long')
    port.write(line+b'\n')

def wait(port,seconds=8):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        message=port.readline(256).decode('ascii','ignore').strip()
        if message.startswith('FL: '):
            return message[4:]
    raise TimeoutError('Нет ответа от FireLamp Pro')

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('port')
    p.add_argument('action',choices=['test','choose','forget','cancel','pair','revoke','owner-set','owner-remove'])
    p.add_argument('--slot',type=int,choices=[1,2,3],default=1)
    opt=p.parse_args()
    import serial
    with serial.Serial(opt.port,115200,timeout=1,write_timeout=2) as port:
        time.sleep(2)
        port.reset_input_buffer()
        if opt.action in ('owner-set','owner-remove'):
            params={}
            if opt.action=='owner-set':
                password=getpass('Новый пароль пользователя owner (12–80 байт) > ')
                if not 12<=len(password.encode())<=80 or '\x00' in password or password!=getpass('Повторите пароль > '):
                    raise ValueError('Длина или повтор пароля не совпадают')
                params['key']=password
            elif input('Снять защиту веб-интерфейса? Введите ДА > ').strip()!='ДА':
                return
            send(port,fl='owner-arm')
            if wait(port)!='press button':
                raise SystemExit('Контроллер не готов к смене владельца')
            input('Нажмите физическую кнопку лампы, затем Enter в течение 30 секунд > ')
            send(port,fl=opt.action,**params)
        elif opt.action=='test':
            ssid=input('SSID сети 2,4 ГГц > ')
            password=getpass('Пароль WPA2 > ')
            if not 1<=len(ssid.encode())<=32 or not 8<=len(password.encode())<=63 or '\x00' in ssid+password:
                raise ValueError('Неподходящая длина SSID или пароля')
            send(port,fl='test',ssid=ssid,key=password)
            answer=wait(port)
            if answer=='testing':answer=wait(port,25)
            if answer!='ready':
                raise SystemExit(answer)
            print('Получен IP. Проверьте доступ к лампе из новой сети.')
            if input(f'Заменить запасной профиль {opt.slot} в NVS? Введите ДА в течение 45 с > ').strip()=='ДА':
                send(port,fl='accept',slot=opt.slot)
            else:
                send(port,fl='cancel')
        else:
            if opt.action=='forget' and input(f'Удалить запасной профиль {opt.slot}? Введите ДА > ').strip()!='ДА':
                return
            send(port,fl=opt.action,slot=opt.slot)
        print(wait(port,70 if opt.action=='choose' else 10))

if __name__=='__main__':
    main()
