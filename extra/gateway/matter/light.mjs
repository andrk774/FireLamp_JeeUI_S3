// Matter.js endpoint for an existing bridge. The caller supplies its own MQTT
// publisher for the gateway's "matter" input. No address or pairing secret here.
import {randomUUID} from 'node:crypto';
import {ExtendedColorLightDevice} from '@matter/main/devices/extended-color-light';
import {BridgedDeviceBasicInformationServer} from '@matter/main/behaviors/bridged-device-basic-information';
import {xyToRgb,miredsToHsv,hsvToRgb} from '@matter/main/behaviors/color-control';

export async function addFireLamp(aggregator,{id,name,publish,onError,initial}){
    if(!/^[a-z0-9_-]{1,32}$/.test(id)||typeof publish!=='function'||typeof onError!=='function')
        throw new TypeError('Expected a stable device id, publisher and error handler');
    const endpoint=await aggregator.add(ExtendedColorLightDevice.with(BridgedDeviceBasicInformationServer),{
        id,bridgedDeviceBasicInformation:{nodeLabel:name,reachable:true,uniqueId:id},
        onOff:{onOff:initial?.on===true},levelControl:{currentLevel:initial?.level??32},
        colorControl:{coupleColorTempToLevelMinMireds:153,colorMode:1,enhancedColorMode:1,
            currentX:20000,currentY:30000,colorTempPhysicalMinMireds:153,colorTempPhysicalMaxMireds:500}
    });
    let timer, queued=Promise.resolve(),dirty=false,chromatic=false,closed=false;
    function flush(){
        clearTimeout(timer);
        if(!dirty||closed)return queued;
        dirty=false;
        const {onOff,levelControl,colorControl:c}=endpoint.state;
        const data={on:onOff.onOff};
        if(data.on){
            data.level=levelControl.currentLevel;
            if(chromatic){
                const rgb=c.colorMode===2 ? hsvToRgb(...miredsToHsv(c.colorTemperatureMireds)) :
                    xyToRgb(c.currentX/65536,c.currentY/65536);
                data.rgb=rgb.map(v=>Math.round(Math.max(0,Math.min(1,v))*255));
            }
        }
        // Capture a single coherent state after the paired X/Y notifications.
        // Retrying a delivery must reuse the same id to avoid a second write.
        const event={client:id,id:randomUUID().replaceAll('-',''),ts:Math.floor(Date.now()/1000),data};
        queued=queued.then(()=>closed?undefined:publish(event)).catch(e=>onError(e,event.id));
        return queued;
    }
    function changed(){
        if(closed)return;
        if(!dirty)timer=setTimeout(flush,35);
        dirty=true;
    }
    function colorChanged(){chromatic=true;changed()}
    const {onOff,levelControl,colorControl}=endpoint.events;
    const listeners=[[onOff.onOff$Changed,changed],[levelControl.currentLevel$Changed,changed],
        ...[colorControl.currentX$Changed,colorControl.currentY$Changed,colorControl.colorMode$Changed,
            colorControl.colorTemperatureMireds$Changed].map(e=>[e,colorChanged])];
    for(const [event,handler] of listeners)event.on(handler);
    return {endpoint,flush,async close(){
        closed=true;clearTimeout(timer);
        for(const [event,handler] of listeners)event.off(handler);
        await queued;
    }};
}
