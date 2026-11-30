import {test, expect} from '@playwright/test';
import {mockApp} from './fixtures';

test('a daily refusal keeps both drafts through reload and only a manual send is admitted', async ({context,page}) => {
  await mockApp(context,{chats:1});
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const sent: {text:string;client_message_id:string}[] = [];
  await context.route('**/web/chats/chat1/messages', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().postDataJSON());
    if (sent.length > 1) return route.fallback();
    await pending;
    return route.fulfill({status:429,json:{error:'turn_limit', details:{used:20,limit:20,registered_limit:20,registration_available:false}}});
  });
  await page.goto('/#chats/chat1');
  const composer = page.getByRole('textbox');
  await composer.fill('Keep the rejected message');
  await page.getByRole('button',{name:'Send message'}).click();
  await expect.poll(() => sent.length).toBe(1);
  await composer.fill('This is a newer draft');
  release();
  const offer = page.getByRole('dialog');
  await expect(offer.getByText('Subscription and payment')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(offer).toHaveCount(0);
  await page.reload();
  await expect(composer).toHaveValue('This is a newer draft');
  await expect(page.getByText('Delivery unconfirmed')).toHaveCount(0);
  await expect(page.getByRole('log').getByText('Keep the rejected message')).toHaveCount(0);
  await page.getByRole('button',{name:'Open saved draft'}).click();
  await expect(composer).toHaveValue('Keep the rejected message');
  expect(sent).toHaveLength(1);
  await page.getByRole('button',{name:'Send message'}).click();
  await expect.poll(() => sent.length).toBe(2);
  await expect(page.getByRole('log').getByText('Keep the rejected message')).toHaveCount(1);
  expect(sent[0].client_message_id).not.toBe(sent[1].client_message_id);
  await page.getByRole('button',{name:'Open saved draft'}).click();
  await expect(composer).toHaveValue('This is a newer draft');
});

test('a throttle is not a daily admission decision and retains the original retry ID', async ({context,page}) => {
  await mockApp(context,{chats:1});
  const ids:string[] = [];
  await context.route('**/web/chats/chat1/messages', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    ids.push(route.request().postDataJSON().client_message_id);
    if (ids.length > 1) return route.fallback();
    return route.fulfill({status:429,json:{error:'rate_limited'}});
  });
  await page.goto('/#chats/chat1');
  await page.getByRole('textbox').fill('Retry me');
  await page.getByRole('button',{name:'Send message'}).click();
  await expect(page.getByText('Delivery unconfirmed')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await expect.poll(() => ids.length).toBe(2);
  expect(ids[0]).toBe(ids[1]);
});
