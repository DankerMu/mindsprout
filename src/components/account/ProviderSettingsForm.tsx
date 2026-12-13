'use client';

import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  isValidProviderBaseUrl,
  parseProviderSettingsInput,
} from '@/contexts/account/domain/provider-settings';
import {
  readCookie,
  SESSION_BINDING_COOKIE,
  SESSION_BINDING_HEADER,
} from '@/shared/session-binding';
import { ConfirmDialog } from '../ui/alert-dialog';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';

const SETTINGS_URL = '/api/settings/provider';
const TEST_URL = '/api/settings/provider/test';
const JSON_HEADERS = { 'Content-Type': 'application/json' };
const KEEP_KEY_PLACEHOLDER = '已设置，留空保持不变';
const UNAVAILABLE_TEXT = '服务器未配置加密密钥，暂时无法使用自定义模型';
const KEY_REQUIRED_TEXT = 'Anthropic 原生协议需要填写 API Key';
const BASE_URL_ERROR_TEXT =
  'Base URL 需为以 http:// 或 https:// 开头的有效地址、不超过 2048 个字符，且不能包含首尾空白、控制字符、query 或 fragment';
const BASE_URL_HINT =
  'Ollama：填写部署服务器能访问到的地址（如 http://<主机>:11434/v1），Key 可留空；需要支持工具调用的模型';
const CLEAR_QUESTION = '确定清除模型配置吗？已保存的 Key 会被删除，之后使用平台默认模型';
const CONTEXT_TOKENS_HINT = '填写模型的真实上下文上限；留空则按 500000 计算';
const GENERIC_FAILURE_TEXT = '操作失败，请稍后重试';
const INPUT_FAILURE_TEXT = '填写的内容不符合要求，请检查后重试';
const FAILURE_TEXTS: Record<number, string> = {
  400: INPUT_FAILURE_TEXT,
  401: '登录已过期，请在新标签页重新登录后继续编辑',
  413: INPUT_FAILURE_TEXT,
};

type Protocol = 'openai-compatible' | 'anthropic';
type Action = 'load' | 'test' | 'save' | 'clear';
/** The fields a check made before sending can name (spec provider-settings "Settings page"). */
type CheckedField = 'baseUrl' | 'apiKey' | 'contextTokens';

/** `field` is set only by a check made before sending: its message shows beside that field. */
interface Feedback {
  text: string;
  error: boolean;
  field?: CheckedField;
}

interface StoredSettings {
  protocol: Protocol;
  baseUrl: string;
  model: string;
  hasKey: boolean;
  contextTokens: number | null;
}

interface SettingsView {
  available: boolean;
  settings: StoredSettings | null;
}

interface FormValues {
  protocol: Protocol;
  baseUrl: string;
  model: string;
  apiKey: string;
  contextTokens: string;
}

type RequestBody = Omit<FormValues, 'contextTokens'> & { contextTokens?: number };

interface Failure {
  text: string | null;
  unavailable: boolean;
}

type ViewResult = { view: SettingsView; failure: null } | { view: null; failure: Failure };

const DEFAULT_VALUES: FormValues = {
  protocol: 'openai-compatible',
  baseUrl: '',
  model: '',
  apiKey: '',
  contextTokens: '',
};
const GENERIC_FAILURE: Failure = { text: GENERIC_FAILURE_TEXT, unavailable: false };
const UNAVAILABLE_FAILURE: Failure = { text: null, unavailable: true };

function isContextTokens(value: unknown): value is number | null {
  return value === null || typeof value === 'number';
}

function readSettings(value: unknown): StoredSettings | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== 'object') return undefined;
  const { protocol, baseUrl, model, hasKey, contextTokens } = value as Record<string, unknown>;
  if (
    (protocol !== 'openai-compatible' && protocol !== 'anthropic') ||
    typeof baseUrl !== 'string' ||
    typeof model !== 'string' ||
    typeof hasKey !== 'boolean' ||
    !isContextTokens(contextTokens)
  )
    return undefined;
  return { protocol, baseUrl, model, hasKey, contextTokens };
}

function settingsValues(settings: StoredSettings): FormValues {
  return {
    protocol: settings.protocol,
    baseUrl: settings.baseUrl,
    model: settings.model,
    apiKey: '',
    contextTokens: settings.contextTokens === null ? '' : String(settings.contextTokens),
  };
}

/** An empty field means no context length; any other text reads as `Number(text)`, which validation requires to be finite. */
function contextTokensValue(text: string): number | undefined {
  return text === '' ? undefined : Number(text);
}

function requestBody({ contextTokens, ...fields }: FormValues): RequestBody {
  const value = contextTokensValue(contextTokens);
  return value === undefined ? fields : { ...fields, contextTokens: value };
}

function readView(value: unknown): SettingsView | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { available, settings: rawSettings } = value as Record<string, unknown>;
  const settings = readSettings(rawSettings);
  if (typeof available !== 'boolean' || settings === undefined) return undefined;
  return { available, settings };
}

function isSchemaValidEmptyAnthropicKey(body: RequestBody): boolean {
  try {
    const input = parseProviderSettingsInput(body);
    return input.protocol === 'anthropic' && input.apiKey === '';
  } catch {
    return false;
  }
}

async function responseFailure(response: Response, action: Action): Promise<Failure> {
  if (response.status === 503) {
    const body: unknown = await response.json().catch(() => null);
    const error =
      body && typeof body === 'object' ? (body as Record<string, unknown>).error : undefined;
    if (error === 'settings-unavailable') return UNAVAILABLE_FAILURE;
    if (action === 'test' && error === 'provider-settings-unavailable')
      return { text: '已保存的 Key 无法使用，请重新填写 API Key', unavailable: false };
  }
  return { text: FAILURE_TEXTS[response.status] ?? GENERIC_FAILURE_TEXT, unavailable: false };
}

async function submissionFailure(
  response: Response,
  action: 'test' | 'save',
  submitted: RequestBody,
): Promise<Failure> {
  if (response.status === 400 && isSchemaValidEmptyAnthropicKey(submitted))
    return { text: KEY_REQUIRED_TEXT, unavailable: false };
  return responseFailure(response, action);
}

async function viewResult(
  response: Response,
  action: 'load' | 'save',
  submitted?: RequestBody,
): Promise<ViewResult> {
  if (response.status !== 200) {
    const failure =
      action === 'save' && submitted
        ? await submissionFailure(response, 'save', submitted)
        : await responseFailure(response, action);
    return { view: null, failure };
  }
  const view = readView(await response.json());
  return view ? { view, failure: null } : { view: null, failure: GENERIC_FAILURE };
}

async function loadSettings(binding: string): Promise<ViewResult> {
  try {
    return await viewResult(
      await fetch(SETTINGS_URL, { headers: { [SESSION_BINDING_HEADER]: binding } }),
      'load',
    );
  } catch {
    return { view: null, failure: GENERIC_FAILURE };
  }
}

function testResultText(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { result, status } = value as Record<string, unknown>;
  if (result === 'http-error')
    return typeof status === 'number' ? `请求失败（HTTP ${String(status)}）` : undefined;
  switch (result) {
    case 'ok':
      return '连接成功';
    case 'auth-failed':
      return '认证失败，请检查 API Key';
    case 'unreachable':
      return '无法连接，请检查 Base URL';
    case 'timeout':
      return '连接超时（15 秒）';
    default:
      return undefined;
  }
}

function canKeepKey(values: FormValues, stored: StoredSettings | null): boolean {
  return (
    stored !== null &&
    stored.hasKey &&
    values.protocol === stored.protocol &&
    values.baseUrl === stored.baseUrl
  );
}

function needsApiKey(values: FormValues, stored: StoredSettings | null): boolean {
  return values.protocol === 'anthropic' && values.apiKey === '' && !canKeepKey(values, stored);
}

function mutationValidationError(
  action: Exclude<Action, 'load'>,
  values: FormValues,
  stored: StoredSettings | null,
): Required<Pick<Feedback, 'text' | 'field'>> | null {
  if (action === 'clear') return null;
  if (!isValidProviderBaseUrl(values.baseUrl))
    return { text: BASE_URL_ERROR_TEXT, field: 'baseUrl' };
  if (needsApiKey(values, stored)) return { text: KEY_REQUIRED_TEXT, field: 'apiKey' };
  const contextTokens = contextTokensValue(values.contextTokens);
  if (contextTokens !== undefined && !Number.isFinite(contextTokens))
    return { text: INPUT_FAILURE_TEXT, field: 'contextTokens' };
  return null;
}

type ControlProps = Pick<ComponentProps<'input'>, 'id' | 'aria-required' | 'aria-describedby'>;

// One field per row, the label above its input (design D14). The required mark sits beside the
// label, outside it, so the label text stays the accessible name; the input carries aria-required
// rather than the native required, so no browser validation pre-empts the form's own messages.
// The field message is appended to the input's description after the hint.
function FieldRow({
  id,
  label,
  required = false,
  hint,
  message,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  message?: string | null;
  children: (control: ControlProps) => ReactNode;
}) {
  const hintId = hint === undefined ? null : `${id}-hint`;
  const messageId = message ? `${id}-error` : null;
  const describedBy = [hintId, messageId].filter((value) => value !== null).join(' ');
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <Label htmlFor={id}>{label}</Label>
        {required ? (
          <span aria-hidden="true" className="text-sm text-destructive">
            *
          </span>
        ) : null}
      </div>
      {children({
        id,
        ...(required ? { 'aria-required': true } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      })}
      {messageId ? (
        <p id={messageId} role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
      {hintId ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function ProviderSettingsForm() {
  const [values, setValues] = useState<FormValues>(DEFAULT_VALUES);
  const [stored, setStored] = useState<StoredSettings | null>(null);
  const [available, setAvailable] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<Action | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const active = useRef(false);
  const mutationLock = useRef(false);
  const loadPromise = useRef<Promise<ViewResult> | null>(null);
  const sessionBinding = useRef<string | null>(null);

  useEffect(() => {
    active.current = true;
    let cancelled = false;
    const binding = (sessionBinding.current ??=
      readCookie(document.cookie, SESSION_BINDING_COOKIE) ?? '');
    loadPromise.current ??= loadSettings(binding);
    void loadPromise.current.then(({ view, failure }) => {
      if (cancelled) return;
      if (failure) {
        if (failure.unavailable) setAvailable(false);
        setFeedback(failure.text ? { text: failure.text, error: true } : null);
      } else {
        setAvailable(view.available);
        setStored(view.settings);
        if (view.settings) setValues(settingsValues(view.settings));
      }
      setLoaded(true);
    });
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, []);

  function update<K extends keyof FormValues>(field: K, value: FormValues[K]) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function fail(failure: Failure) {
    if (!active.current) return;
    if (failure.unavailable) setAvailable(false);
    setFeedback(failure.text ? { text: failure.text, error: true } : null);
  }

  async function performMutation(action: Exclude<Action, 'load'>, operation: () => Promise<void>) {
    if (mutationLock.current || !loaded || (!available && action !== 'clear')) return;
    const validationError = mutationValidationError(action, values, stored);
    if (validationError) {
      setFeedback({ ...validationError, error: true });
      return;
    }

    mutationLock.current = true;
    setPending(action);
    setFeedback(null);
    try {
      await operation();
    } catch {
      fail(GENERIC_FAILURE);
    } finally {
      if (active.current) {
        mutationLock.current = false;
        setPending(null);
      }
    }
  }

  async function clearSettings() {
    const response = await fetch(SETTINGS_URL, {
      method: 'DELETE',
      headers: {
        ...JSON_HEADERS,
        [SESSION_BINDING_HEADER]: sessionBinding.current ?? '',
      },
      body: '{}',
    });
    const failure = response.status === 204 ? null : await responseFailure(response, 'clear');
    if (!active.current) return;
    if (failure) fail(failure);
    else {
      setStored(null);
      setValues(DEFAULT_VALUES);
      setFeedback({ text: '已清除，将使用平台默认模型', error: false });
    }
  }

  async function testConnection() {
    const body = requestBody(values);
    const response = await fetch(TEST_URL, {
      method: 'POST',
      headers: {
        ...JSON_HEADERS,
        [SESSION_BINDING_HEADER]: sessionBinding.current ?? '',
      },
      body: JSON.stringify(body),
    });
    if (response.status !== 200) {
      fail(await submissionFailure(response, 'test', body));
      return;
    }
    const text = testResultText(await response.json());
    if (!active.current) return;
    setFeedback(text ? { text, error: false } : { text: GENERIC_FAILURE_TEXT, error: true });
  }

  async function saveSettings() {
    const body = requestBody(values);
    const result = await viewResult(
      await fetch(SETTINGS_URL, {
        method: 'PUT',
        headers: {
          ...JSON_HEADERS,
          [SESSION_BINDING_HEADER]: sessionBinding.current ?? '',
        },
        body: JSON.stringify(body),
      }),
      'save',
      body,
    );
    if (!active.current) return;
    if (result.failure) fail(result.failure);
    else if (result.view.settings === null) fail(GENERIC_FAILURE);
    else {
      const settings = result.view.settings;
      setAvailable(result.view.available);
      setStored(settings);
      setValues(settingsValues(settings));
      setFeedback({ text: '已保存', error: false });
    }
  }

  const locked = !loaded || pending !== null;
  const fieldsDisabled = locked || !available;
  const keepPlaceholder = canKeepKey(values, stored) ? KEEP_KEY_PLACEHOLDER : undefined;
  const fieldMessage = (field: CheckedField) => (feedback?.field === field ? feedback.text : null);
  const protocolChoice = (protocol: Protocol, label: string) => (
    <Label className="has-disabled:opacity-50">
      <input
        type="radio"
        name="protocol"
        value={protocol}
        className="accent-primary"
        checked={values.protocol === protocol}
        disabled={fieldsDisabled}
        onChange={() => {
          update('protocol', protocol);
        }}
      />
      {label}
    </Label>
  );

  return (
    <form
      aria-label="模型设置"
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void performMutation('save', saveSettings);
      }}
    >
      <p className="text-sm text-muted-foreground">
        {stored ? '当前使用：自定义模型' : '当前使用：平台默认模型'}
      </p>
      {available ? null : (
        <p role="alert" className="text-sm text-destructive">
          {UNAVAILABLE_TEXT}
        </p>
      )}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">协议</legend>
        <div className="flex flex-wrap gap-4">
          {protocolChoice('openai-compatible', 'OpenAI 兼容')}
          {protocolChoice('anthropic', 'Anthropic 原生')}
        </div>
      </fieldset>
      <FieldRow
        id="provider-base-url"
        label="Base URL"
        required
        hint={BASE_URL_HINT}
        message={fieldMessage('baseUrl')}
      >
        {(control) => (
          <Input
            {...control}
            name="baseUrl"
            value={values.baseUrl}
            disabled={fieldsDisabled}
            onChange={(event) => {
              update('baseUrl', event.currentTarget.value);
            }}
          />
        )}
      </FieldRow>
      <FieldRow
        id="provider-api-key"
        label="API Key"
        required={values.protocol === 'anthropic'}
        message={fieldMessage('apiKey')}
      >
        {(control) => (
          <Input
            {...control}
            name="apiKey"
            type="password"
            autoComplete="new-password"
            value={values.apiKey}
            placeholder={keepPlaceholder}
            disabled={fieldsDisabled}
            onChange={(event) => {
              update('apiKey', event.currentTarget.value);
            }}
          />
        )}
      </FieldRow>
      <FieldRow id="provider-model" label="模型" required>
        {(control) => (
          <Input
            {...control}
            name="model"
            value={values.model}
            disabled={fieldsDisabled}
            onChange={(event) => {
              update('model', event.currentTarget.value);
            }}
          />
        )}
      </FieldRow>
      <FieldRow
        id="provider-context-tokens"
        label="上下文长度（tokens）"
        hint={CONTEXT_TOKENS_HINT}
        message={fieldMessage('contextTokens')}
      >
        {(control) => (
          <Input
            {...control}
            name="contextTokens"
            type="text"
            inputMode="numeric"
            value={values.contextTokens}
            disabled={fieldsDisabled}
            onChange={(event) => {
              update('contextTokens', event.currentTarget.value);
            }}
          />
        )}
      </FieldRow>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={fieldsDisabled}
          onClick={() => {
            void performMutation('test', testConnection);
          }}
        >
          测试连接
        </Button>
        <Button type="submit" variant="default" disabled={fieldsDisabled}>
          保存
        </Button>
        <ConfirmDialog
          triggerLabel="清除配置"
          disabled={locked}
          question={CLEAR_QUESTION}
          confirmLabel="清除"
          onConfirm={() => {
            void performMutation('clear', clearSettings);
          }}
        />
      </div>
      {feedback && !feedback.field ? (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={feedback.error ? 'text-sm text-destructive' : 'text-sm text-foreground'}
        >
          {feedback.text}
        </p>
      ) : null}
    </form>
  );
}
