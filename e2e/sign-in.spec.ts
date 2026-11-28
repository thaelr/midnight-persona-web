import {test,expect} from '@playwright/test';
import {createHash} from 'node:crypto';
import {mockApp,userId} from './fixtures';

function session(provider:string){
 const now=Math.floor(Date.now()/1000),user={id:userId,aud:'authenticated',role:'authenticated',app_metadata:{provider},user_metadata:{},identities:[],created_at:'2026-01-01T00:00:00Z'};
 const token=[{alg:'HS256',typ:'JWT'},{sub:userId,exp:now+3600}].map(part=>Buffer.from(JSON.stringify(part)).toString('base64url')).join('.')+'.fixture';
 return {user,access_token:token,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,expires_at:now+3600};
}
for(const provider of ['google','custom:telegram'])test(provider+' sign-in returns through the SDK PKCE exchange before bootstrap',async({context,page})=>{
 const fixture=await mockApp(context,{session:false});let challenge='',exchanges=0,guestCalls=0;
 await context.route('**/auth/v1/settings',r=>r.fulfill({json:{external:{google:true,anonymous_users:true}}}));
 await context.route('**/auth/v1/signup',r=>{guestCalls++;return r.abort();});
 await context.route('**/auth/v1/authorize?**',r=>{
   const url=new URL(r.request().url());expect(url.searchParams.get('provider')).toBe(provider);
   expect(url.searchParams.get('code_challenge_method')?.toLowerCase()).toBe('s256');
   challenge=url.searchParams.get('code_challenge')!;expect(challenge).toMatch(/^[\w-]{43}$/);
   const redirect=url.searchParams.get('redirect_to');expect(redirect).toBe('http://127.0.0.1:5177/');
   return r.fulfill({status:302,headers:{Location:redirect+'?code=fixture-authorization-code'}});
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
