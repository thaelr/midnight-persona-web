import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mockApp,profile,userId,webOrigin} from './fixtures';

test('a late bootstrap cannot replace the new account after sign-out and sign-in in another tab',async({context,page})=>{
 await mockApp(context);
 const next=session('anonymous','00000000-0000-4000-8000-000000000099');
 const nextProfile={...profile,user_id:'00000000-0000-4000-8000-000000000100',display_name:'New reader'};
 let first=true,release!:()=>void,started!:()=>void;
 const pending=new Promise<void>(r=>{started=r;}),wait=new Promise<void>(r=>{release=r;});
 await context.route('**/auth/v1/signup',r=>r.fulfill({json:next}));
 const activeProfile=(header:string|undefined)=>header==='Bearer '+next.access_token?nextProfile:profile;
 await context.route('**/web/me',r=>r.fulfill({json:activeProfile(r.request().headers().authorization)}));
 await context.route('**/web/auth/bootstrap',async r=>{
  const account=activeProfile(r.request().headers().authorization);
  if(first){first=false;started();await wait;}
  await r.fulfill({json:account}).catch(()=>{});
 });
 await page.goto('/#profile');await pending;
 const other=await context.newPage();
 try{
  await other.goto('/#profile');await expect(other.getByText('Test reader')).toBeVisible();
  await other.getByRole('button',{name:'Sign out',exact:true}).click();
  await expect(page.getByRole('button',{name:'Continue as a guest'})).toBeVisible();
  await other.getByRole('button',{name:'Continue as a guest'}).click();
  await expect(page.getByText('New reader')).toBeVisible();await expect(other.getByText('New reader')).toBeVisible();
  release();await page.getByRole('button',{name:'Access & Credits',exact:false}).first().click();
  await expect(page.getByText('New reader')).toBeVisible();await expect(page.getByText('Test reader')).toHaveCount(0);
 }finally{release();await other.close();}
});

function session(provider:string,id=userId){
 const now=Math.floor(Date.now()/1000),user={id,aud:'authenticated',role:'authenticated',app_metadata:{provider},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'};
 const token=[{alg:'HS256',typ:'JWT'},{sub:id,exp:now+3600}].map(part=>Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')+'.fixture';
 return {user,access_token:token,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,expires_at:now+3600};
}
for(const provider of ['google','custom:telegram'])test(provider+' sign-in returns through the SDK PKCE exchange before bootstrap',async({context,page})=>{
 const fixture=await mockApp(context,{session:false,authMethods:[provider==='google'?'google':'telegram']});let challenge='',exchanges=0,guestCalls=0;
 await context.route('**/auth/v1/settings',r=>r.fulfill({json:{external:{google:true,anonymous_users:true}}}));
 await context.route('**/auth/v1/signup',r=>{guestCalls++;return r.abort();});
 await context.route('**/auth/v1/authorize?**',r=>{
   const url=new URL(r.request().url());expect(url.searchParams.get('provider')).toBe(provider);
   expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
   challenge=url.searchParams.get('code_challenge')!;expect(challenge).toMatch(/^[\w-]{43}$/);
   const redirect=new URL(url.searchParams.get('redirect_to')!);expect(redirect.origin+redirect.pathname).toBe(webOrigin+'/');
   expect(redirect.searchParams.get('auth_return')).toMatch(/^[a-f0-9-]{36}$/);redirect.searchParams.set('code','fixture-authorization-code');
   return r.fulfill({status:302,headers:{Location:redirect.href}});
 });
 await context.route('**/auth/v1/token?grant_type=pkce',r=>{
   const body=r.request().postDataJSON();expect(body.auth_code).toBe('fixture-authorization-code');
   expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(challenge);exchanges++;
   return r.fulfill({json:session(provider)});
 });
 await page.goto('/');await page.getByRole('button',{name:'Continue with '+(provider==='google'?'Google':'Telegram')}).click();
 await expect(page.getByRole('button',{name:'Characters',exact:true})).toBeVisible();
 expect(exchanges).toBe(1);expect(guestCalls).toBe(0);expect(fixture.counts['/web/auth/bootstrap']).toBe(1);
});
test('guest enters once while disabled Google and missing Telegram stay out of the sign-in choices',async({context,page})=>{
 const fixture=await mockApp(context,{session:false});let guests=0;
 await context.route('**/config.json',r=>r.fulfill({json:{apiBaseUrl:'https://gateway.test',supabaseUrl:'https://mp-test.supabase.co',supabasePublishableKey:'fixture-public-key',telegramAuthProvider:''}}));
 await context.route('**/auth/v1/settings',r=>r.fulfill({json:{external:{google:false,anonymous_users:true}}}));
 await context.route('**/auth/v1/signup',r=>{guests++;return r.fulfill({json:session('anonymous')});});
 const settings=page.waitForResponse(r=>r.url().endsWith('/auth/v1/settings'));await page.goto('/');await settings;
 await expect(page.getByRole('button',{name:'Continue with Google'})).toHaveCount(0);await expect(page.getByRole('button',{name:'Continue with Telegram'})).toHaveCount(0);
 await page.getByRole('button',{name:/Continue as a guest/}).click();await expect(page.getByRole('button',{name:'Characters',exact:true})).toBeVisible();
 expect(guests).toBe(1);expect(fixture.counts['/web/auth/bootstrap']).toBe(1);
});
