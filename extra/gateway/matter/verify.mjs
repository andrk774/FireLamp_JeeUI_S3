// Real Matter.js controller + aggregated color light on a simulated IP network.
// All fabric data lives in memory. Nothing is advertised on the user's LAN.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {ServerNode,Environment,NetworkSimulator,Network,MockStorageService,ControllerBehavior,
    Logger,LogLevel,FabricId,Seconds,Crypto,Entropy} from '@matter/main';
import {AggregatorEndpoint} from '@matter/main/endpoints/aggregator';
import {addFireLamp} from './light.mjs';

Logger.level=LogLevel.ERROR;
const network=new NetworkSimulator();
async function create(id,index,config={}){
    const env=new Environment(id), crypto=Environment.default.get(Crypto);
    env.set(Crypto,crypto);env.set(Entropy,crypto);
    env.set(Network,network.addHost(index));
    new MockStorageService(env);
    return ServerNode.create(ServerNode.RootEndpoint.with(ControllerBehavior),{id,environment:env,...config});
}
let bridge,controller,lamp;
try{
    const log=[],errors=[];
    bridge=await create('bridge',1);
    const rooms=await bridge.add(AggregatorEndpoint,{id:'rooms'});
    lamp=await addFireLamp(rooms,{id:'virtual',name:'FireLamp',publish:event=>log.push(event),onError:e=>errors.push(e)});
    await bridge.start();
    controller=await create('controller',2,{controller:{adminFabricId:FabricId(1)},commissioning:{enabled:false}});
    await controller.start();
    const {passcode,discriminator}=bridge.state.commissioning;
    const peer=await controller.peers.commission({passcode,discriminator,timeout:Seconds(90)});
    await peer.start();
    const remote=[...[...peer.parts][0].parts][0];
    assert.equal(remote.number,lamp.endpoint.number);
    async function invoke(command){
        await remote.act(command);await lamp.flush();assert.deepEqual(errors,[]);
    }
    assert.equal(log.length,0);
    await invoke(agent=>agent.onOff.on());
    assert.equal(log.at(-1).data.on,true);
    const options={transitionTime:0,optionsMask:{},optionsOverride:{}};
    await invoke(agent=>agent.levelControl.moveToLevelWithOnOff({level:120,...options}));
    assert.equal(log.at(-1).data.level,120);
    await invoke(agent=>agent.colorControl.moveToColor({colorX:21000,colorY:15000,...options}));
    const color=log.at(-1);
    assert.equal(color.data.rgb.length,3);
    assert.ok(color.data.rgb[2]>color.data.rgb[1]);
    await invoke(agent=>agent.colorControl.moveToColor({colorX:21000,colorY:15000,...options}));
    assert.equal(log.at(-1),color);
    await invoke(agent=>agent.onOff.off());
    assert.equal(log.at(-1).data.on,false);
    const sim=spawnSync(process.env.PYTHON||'python3',['-B',fileURLToPath(new URL('./verify.py',import.meta.url))],
        {input:JSON.stringify(log),encoding:'utf8'});
    assert.equal(sim.status,0,sim.stderr);
    console.log('Matter controller + bridge:',sim.stdout.trim());
} finally {
    await lamp?.close();await controller?.close();await bridge?.close();
}
