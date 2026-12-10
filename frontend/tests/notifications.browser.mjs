// Entire application in a real browser with synthetic users and intercepted APIs.
// Permission/PushManager doubles verify UI integration, not real Web Push delivery.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdir, writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from 'playwright';

process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_synthetic';
process.env.VITE_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString('base64url');
process.env.VITE_MIRIAN_AI_ENVIRONMENT = 'isolated';
process.env.VITE_MIRIAN_AI_FRONTEND_VERSION = 'notifications-browser-mock';
const frontend = fileURLToPath(new URL('..', import.meta.url));
const artifacts = fileURLToPath(new URL('../node_modules/.cache/notification-audit/', import.meta.url));
await mkdir(artifacts, {recursive:true});
const server = await createServer({root:frontend, server:{host:'127.0.0.1',port:5175,strictPort:true}, mode:'test'});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const api = process.env.VITE_SUPABASE_URL;
const authStorageKey = `sb-${new URL(api).hostname.split('.')[0]}-auth-token`;
const browser = await chromium.launch({channel:'msedge',headless:true});
const results=[];
try {
    for (const scope of ['client','admin']) for (const width of [390,1440]) {
        const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
        const user={id:'11111111-1111-4111-8111-111111111111',email:scope==='admin'?'mirian201420@gmail.com':'test@example.invalid',role:'authenticated',aud:'authenticated',user_metadata:{}};
        const jwt=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({sub:user.id,exp:2200000000,role:'authenticated'})).toString('base64url')}.test`;
        await context.addInitScript(({user,jwt,authStorageKey})=>{
            localStorage.setItem(authStorageKey,JSON.stringify({access_token:jwt,refresh_token:'test-only',expires_at:2200000000,expires_in:3600,token_type:'bearer',user}));
            let subscription=null, permission='default';
            const state={requests:0,denied:false};window.pushFixture=state;
            Object.defineProperty(window,'Notification',{configurable:true,value:{get permission(){return permission;},async requestPermission(){state.requests++;permission=state.denied?'denied':'granted';return permission;}}});
            Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
            const reg={active:{},pushManager:{async getSubscription(){return subscription;},async subscribe(){subscription={toJSON:()=>({endpoint:'https://push.invalid/synthetic',keys:{p256dh:'test',auth:'test'}}),async unsubscribe(){subscription=null;}};return subscription;}}};
            Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{async register(){return reg;},async getRegistration(){return reg;},ready:Promise.resolve(reg)}});
        },{user,jwt,authStorageKey});
        await context.routeWebSocket(/.*/,socket=>socket.close());
        let registered=false;
        const notifications=[{id:'n1',type:'appointment-confirmed',title:'Confirmação de teste',message:'Mensagem sintética',data:{},entity_type:'appointment',entity_id:null,created_at:'2026-11-14T12:00:00Z',read_at:null}];
        const observedApi=[];
        await context.route('**/*',async route=>{
            const request=route.request(),url=new URL(request.url());
            if(url.origin===origin)return route.continue();
            if(url.origin!==api)return route.abort();
            const name=url.pathname.split('/').at(-1);
            observedApi.push({name,method:request.method()});
            const json=body=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
            if(name==='user')return json(user);
            if(name==='token')return json({access_token:jwt,refresh_token:'test-only',expires_in:3600,user});
            if(name==='get_my_client_profile')return json([{id:'22222222-2222-4222-8222-222222222222',full_name:'Cliente Teste',phone:'48999999999',email:user.email,user_id:user.id}]);
            if(name==='client_notifications')return json(notifications);
            if(name==='mark_all_client_notifications_read'){notifications[0].read_at=new Date().toISOString();return json(null);}
            if(name===`${scope}-web-push`){const {action}=request.postDataJSON();if(action==='subscribe')registered=true;if(action==='unsubscribe')registered=false;return json({registered,ok:true});}
            if(name==='services')return json([{id:1,name:'Gel',description:'Teste',duration_minutes:90,price_cents:7000,display_order:1}]);
            return json([]);
        });
        const page=await context.newPage(),errors=[],browserRequests=[];
        page.on('pageerror',e=>errors.push(e.message));
        page.on('request',request=>browserRequests.push({url:request.url(),method:request.method()}));
        page.on('response',response=>{if(browserRequests.length<80){const request=browserRequests.findLast(item=>item.url===response.url());if(request)request.status=response.status();}});
        page.on('requestfailed',request=>{const item=browserRequests.findLast(entry=>entry.url===request.url());if(item)item.failure=request.failure()?.errorText??'failed';});
        await page.goto(origin+(scope==='admin'?'/admin':'/'));
        const bell=page.getByRole('button',{name:scope==='admin'?'Abrir Central de Notificações':'Notificações',exact:true});
        try { await bell.waitFor({state:'visible',timeout:5000}); }
        catch (error) {
            const diagnostic={scope,width,url:page.url(),body:(await page.locator('body').innerText()).slice(0,1200),errors,observedApi,browserRequests:browserRequests.slice(0,40)};
            throw new Error(`Notification entry did not render: ${JSON.stringify(diagnostic)}`,{cause:error});
        }
        assert.equal(await page.evaluate(()=>window.pushFixture.requests),0);
        await bell.click();
        const dialog=page.getByRole('dialog',{name:'Notificações',exact:true});
        await dialog.waitFor();
        if(scope==='client'){
            await dialog.getByText('Confirmação de teste',{exact:true}).waitFor();
            assert.equal(await bell.locator('.client-notification-badge').innerText(),'1');
            await dialog.getByRole('button',{name:'Marcar todas como lidas'}).click();
            await page.waitForFunction(()=>!document.querySelector('.client-notification-badge'));
        }
        const toggle=dialog.getByRole('switch');
        await toggle.click();
        await page.waitForFunction(()=>document.querySelector('[role="switch"]')?.getAttribute('aria-checked')==='true');
        assert.equal(registered,true);
        assert.equal(await page.evaluate(()=>window.pushFixture.requests),1);
        await page.screenshot({path:`${artifacts}/${scope}-${width}.png`,fullPage:true});
        await page.reload();await bell.waitFor({state:'visible'});await bell.click();
        // Browser double resets the physical subscription on refresh. Backend
        // scope alone must not display a false active device.
        await page.waitForFunction(()=>document.querySelector('[role="switch"]')?.getAttribute('aria-checked')==='false');
        await page.evaluate(()=>window.pushFixture.denied=true);
        await dialog.getByRole('switch').click();
        await dialog.getByText(/permissão.*não foi concedida|Permissão.*bloqueada/i).first().waitFor();
        assert.equal(await dialog.getByRole('switch').getAttribute('aria-checked'),'false');
        assert.deepEqual(errors,[]);
        results.push({scope,width,bell:true,central:true,permissionGranted:true,permissionDenied:true,syntheticSubscription:true,errors});
        await context.close();
    }
    // Actual worker registration/activation without the PushManager double.
    const context=await browser.newContext();const page=await context.newPage();
    await page.goto(origin+'/push-sw.js');
    const worker=await page.evaluate(async()=>{await navigator.serviceWorker.register('/push-sw.js',{scope:'/'});const reg=await navigator.serviceWorker.ready;return{active:!!reg.active,pushManager:!!reg.pushManager,permission:Notification.permission};});
    assert.equal(worker.active,true);assert.equal(worker.pushManager,true);
    results.push({realServiceWorker:worker});await context.close();
    await writeFile(`${artifacts}/results.json`,JSON.stringify(results,null,2));
    console.log(JSON.stringify({browserScenarios:4,passed:results.length,realDeliveryTested:false}));
} finally {await browser.close();await server.close();}
