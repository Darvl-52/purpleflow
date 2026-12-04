import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { launch, makeSandbox, quit } from './harness';

// Деньги и вход в PurpleSchool: токены кончаются — «язычок» над полем ввода и ссылка в подвале панели;
// кончились посреди ответа — плашка «Пополнить» под ошибкой. Все ссылки — на тарифы с меткой места.
const EMAIL = 'billing@example.com';
const KEY = {
  id: 1,
  name: 'PurpleFlow',
  proxyKey: 'sk-test-bill',
  effectiveStatus: 'ACTIVE',
  createdAt: '2026-11-01T00:00:00.000Z',
  lastUsedAt: null,
};

function fakeApi() {
  const token = `h.${Buffer.from(JSON.stringify({ email: EMAIL })).toString('base64url')}.s`;
  return http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const route = `${req.method} ${(req.url ?? '').split('?')[0]}`;
      const json = (data: unknown, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
      if (route === 'POST /auth/login') return json({ accessToken: token });
      if (route === 'GET /user/profile') return json({ profile: { name: 'Плательщик' } });
      if (route === 'GET /public/ai-proxy/api-keys') return json({ items: [KEY], activeKeysLimit: 10 });
      // Без подписки, 92% израсходовано, хватит примерно на день.
      if (route === 'GET /public/ai-proxy/overview')
        return json({
          balance: {
            totalInitialUnits: '12500000',
            usedUnits: '11500000',
            usedPercentage: 92,
            remainingUnits: '1000000',
            nonRolloverRemainingUnits: '0',
            averageDailyUnitsSpend: '900000',
            estimatedRemainingDays: 1,
          },
          currentPlan: null,
        });
      return json({ statusCode: 404, message: 'Not Found' }, 404);
    });
  });
}

test('баланс: кончаются — язычок и ссылка в подвале; кончились в чате — «Пополнить» под ошибкой', async () => {
  const api = fakeApi();
  await new Promise<void>((r) => api.listen(0, '127.0.0.1', r));
  const box = makeSandbox({ settings: { enabledAgents: ['claude'] } });
  const l = await launch(box, { PURPLEFLOW_API_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}` });
  const p = l.page;
  try {
    await p.getByRole('button', { name: 'Настройки' }).click();
    await p.getByRole('tab', { name: 'Аккаунт' }).click();
    await p.getByLabel('Email').fill(EMAIL);
    await p.locator('form.auth input[type=password]').fill('password123');
    await p.locator('form.auth').getByRole('button', { name: 'Войти' }).click();
    await expect(p.locator('form.auth')).toHaveCount(0);

    await p.getByRole('button', { name: 'Создать', exact: true }).click();
    await p.getByRole('menuitem', { name: /Чат/ }).click();

    const strip = p.getByRole('status', { name: 'Баланс PurpleSchool' });
    await expect(strip).toContainText('Осталось 1 млн токенов — примерно на 1 день работы');
    await expect(strip).toContainText('20% дешевле');
    const pick = strip.getByRole('link', { name: 'Выбрать подписку' });
    await expect(pick).toHaveAttribute('href', /utm_source=purpleflow.*utm_campaign=low.*utm_content=compose.*#ai-proxy-plans$/);
    await expect(p.locator('.side-limit-link')).toHaveAttribute('href', /utm_campaign=low&utm_content=sidebar/);
    if (process.env.PURPLEFLOW_SHOTS) await p.screenshot({ path: path.join(box.root, '..', 'pf-billing-low.png') });

    const input = p.locator('.chat-compose textarea');
    await input.fill('КОНЧИЛИСЬ_ТОКЕНЫ сделай лендинг');
    await input.press('Enter');
    const card = p.getByRole('note').filter({ hasText: 'Закончились токены PurpleSchool' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('повторите сообщение');
    await expect(card.getByRole('link', { name: 'Пополнить' })).toHaveAttribute('href', /utm_campaign=balance&utm_content=chat_error/);
    if (process.env.PURPLEFLOW_SHOTS) {
      await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(box.root, '..', 'pf-billing-chat-error.png') });
    }

    // Скрыть язычок до завтра.
    await strip.getByRole('button', { name: 'Скрыть до завтра' }).click();
    await expect(strip).toHaveCount(0);
  } finally {
    await quit(l);
    api.close();
    box.cleanup();
  }
});
