import { expect, type Page } from '@playwright/test';

declare global {
  interface Window {
    credentialHydration: { queued: (() => void)[]; release: () => void };
  }
}

export async function holdCredentialHydration(page: Page) {
  await page.addInitScript(() => {
    const queued: (() => void)[] = [];
    let held = true;
    window.credentialHydration = {
      queued,
      release: () => {
        held = false;
        for (const send of queued.splice(0)) send();
      },
    };
    // React Scheduler posts null to wake its MessageChannel; hold the wakeup, not the scripts.
    window.MessageChannel = class extends MessageChannel {
      constructor() {
        super();
        this.port2.postMessage = new Proxy(this.port2.postMessage.bind(this.port2), {
          apply(send, _port, args: [unknown]) {
            if (held && args[0] === null) {
              queued.push(() => {
                send(...args);
              });
            } else send(...args);
          },
        });
      }
    };
  });
}

export async function waitForCredentialHydrationWakeup(page: Page) {
  await page.waitForFunction(() => window.credentialHydration.queued.length > 0);
}

export async function releaseCredentialHydration(page: Page) {
  await page.evaluate(() => {
    window.credentialHydration.release();
  });
}

/**
 * Submits the named credential form through its JSON handler: nothing touches the form until it
 * carries data-hydrated="true", so the click never reaches the native fallback. Asserts nothing
 * about the outcome; callers own the URL, session and error assertions.
 */
export async function submitCredentials(
  page: Page,
  credentials: {
    action: '登录' | '注册';
    username: string;
    password: string;
    confirmation?: string;
  },
) {
  const { action, username, password } = credentials;
  const form = page.getByRole('form', { name: action, exact: true });
  await expect(form).toHaveAttribute('data-hydrated', 'true');
  await form.getByLabel('用户名', { exact: true }).fill(username);
  await form.getByLabel('密码', { exact: true }).fill(password);
  if (action === '注册') {
    await form.getByLabel('确认密码', { exact: true }).fill(credentials.confirmation ?? password);
  }
  await form.getByRole('button', { name: action, exact: true }).click();
}
