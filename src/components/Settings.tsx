import { useState } from 'react';
import { Bug, CheckCircle2, Github } from 'lucide-react';
import { useStore } from '../store';
import { Modal } from './ui';
import { useWorkspacePanels } from '../workspacePanels';
import { ModelTest } from './ModelTest';
import { PaletteSettings } from './PaletteSettings';
import { ModelDropdown, type ModelOption } from './ModelDropdown';
import { useAddedModels } from '../addedModels';
import type { ProviderId, PublicProvider } from '../providers';
type Theme = 'light' | 'dark' | 'system';
import { ProviderSetup } from './ProviderSetup';
import { modelDiscoveryLabel } from '../modelDiscovery';
import {
  catalogLabel,
  catalogModelChoices,
  catalogSources,
  hasPublicCatalog,
} from '../modelCatalog';
import { apiFetch } from '../api';
import { releases } from '../releases';
import { appVersion } from '../version';
import { ProviderIcon } from './ProviderIcon';
import { hostedMode } from '../hostedMode';

/** Every provider that can answer right now, so people can see which keys they have connected. */
function ConnectedProviders({
  providers,
  current,
}: {
  providers: PublicProvider[];
  current: ProviderId;
}) {
  const connected = providers.filter((p) => p.configured);
  return (
    <section className="connected-providers" aria-labelledby="connected-providers-title">
      <h3 id="connected-providers-title">Connected</h3>
      {connected.length ? (
        <ul>
          {connected.map((p) => (
            <li key={p.id} data-current={p.id === current}>
              <span className="connected-icon" aria-hidden="true">
                <ProviderIcon provider={p.id} />
              </span>
              <span className="connected-text">
                <strong>{p.name}</strong>
                <span>
                  {p.id === 'ollama'
                    ? 'Running on this computer'
                    : p.hasKey
                      ? 'Key saved'
                      : 'Ready'}
                  {p.defaultModel ? `, default ${p.defaultModel}` : ''}
                </span>
              </span>
              <button
                type="button"
                className="text-button"
                aria-label={`Manage ${p.name}`}
                aria-current={p.id === current || undefined}
                onClick={() =>
                  useWorkspacePanels
                    .getState()
                    .navigate(() => useStore.setState({ settingsProvider: p.id }))
                }
              >
                Manage
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">
          No provider is connected yet. Choose one below and add its API key to start asking.
        </p>
      )}
    </section>
  );
}

export function ModelsPanel() {
  const providers = useStore((s) => s.providers);
  const provider = useStore((s) => s.settingsProvider);
  const selected = providers.find((p) => p.id === provider);
  return (
    <Modal
      title="Models"
      kind="models"
      className="settings-dialog models-dialog"
      onClose={() => useStore.setState({ modelsOpen: false })}
    >
      <div className="dialog-body">
        <p className="dialog-subtitle">
          {hostedMode
            ? 'Choose your AI provider. Keys are encrypted on the server and never sent back to your browser.'
            : 'Choose your AI provider. Keys stay on this server.'}
        </p>
        <ConnectedProviders providers={providers} current={provider} />
        <label htmlFor="settings-provider">Provider</label>
        <select
          id="settings-provider"
          value={provider}
          onChange={(e) => {
            const id = e.target.value as ProviderId;
            useWorkspacePanels
              .getState()
              .navigate(() => useStore.setState({ settingsProvider: id }));
          }}
        >
          {providers.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        {selected && <ProviderSettings key={provider} provider={selected} />}
        {!selected && (
          <p role="status">
            Provider settings are unavailable. Check that the local API server is running.
          </p>
        )}
      </div>
    </Modal>
  );
}

export function SettingsPanel({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const [layoutStatus, setLayoutStatus] = useState('');
  return (
    <Modal
      title="Settings"
      kind="settings"
      className="settings-dialog"
      onClose={() => useStore.setState({ settingsOpen: false })}
    >
      <div className="dialog-body">
        <section>
          <h3>Appearance</h3>
          <label className="appearance-field">
            Color theme
            <select
              aria-label="Color theme"
              value={theme}
              onChange={(e) => onThemeChange(e.target.value as Theme)}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
          <PaletteSettings />
          <p className="muted">
            Canvases stay in this browser. Use Backups before changing browser or origin.
          </p>
        </section>
        <section className="window-layout-settings">
          <h3>Window layout</h3>
          <p>
            Panels can float, dock, or snap to half the workspace. Layout is remembered for each
            panel; open panels and drafts are not.
          </p>
          <button
            type="button"
            onClick={() => {
              useWorkspacePanels.getState().resetLayout();
              setLayoutStatus('Window layout reset.');
            }}
          >
            Reset window layout
          </button>
          {layoutStatus && <p role="status">{layoutStatus}</p>}
        </section>
      </div>
    </Modal>
  );
}

function ProviderSettings({ provider }: { provider: PublicProvider }) {
  const discovery = useStore((s) => s.modelDiscovery[provider.id]);
  const catalog = useStore((s) => s.modelCatalog);
  const publicCatalog = hasPublicCatalog(provider.id);
  const choices = catalogModelChoices(provider, catalog, discovery);
  const added = useAddedModels((s) => s.models);
  const [key, setKey] = useState('');
  const [baseURL, setBaseURL] = useState(provider.baseURL);
  const [model, setModel] = useState(provider.defaultModel);
  const [models, setModels] = useState(provider.extraModels.join('\n'));
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const options: ModelOption[] = choices.map((id) => ({
    provider: provider.id,
    model: id,
    section: provider.id === 'ollama' ? 'Installed locally' : 'Latest generation',
  }));
  for (const id of [
    ...models.split('\n'),
    ...added.filter((c) => c.provider === provider.id).map((c) => c.model),
    model,
  ]) {
    if (id.trim() && !options.some((o) => o.model === id.trim()))
      options.push({
        provider: provider.id,
        model: id.trim(),
        section: id === model ? 'Current' : 'Added by ID',
      });
  }
  const local = provider.id === 'ollama';
  const custom = provider.id === 'custom';
  const report = (err: unknown) => {
    if (
      err instanceof TypeError &&
      (err.message === 'Failed to fetch' || err.message.includes('fetch'))
    ) {
      setError(
        'Cannot connect to local server. Make sure the Branchboard server is running (npm run dev).',
      );
      return;
    }
    setError(err instanceof Error ? err.message : 'Unable to save settings.');
  };
  const save = async (removeKey = false) => {
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (!removeKey && custom && !model.trim())
        throw new Error('Choose a model or add its exact ID before saving.');
      const response = await apiFetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: provider.id,
          ...(removeKey ? { apiKey: '' } : key.trim() ? { apiKey: key } : {}),
          ...(local || custom ? { baseURL } : {}),
          model,
          models: models
            .split('\n')
            .map((m) => m.trim())
            .filter(Boolean),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Unable to save settings.');
      useStore.getState().applyConfig(result, provider.id);
      setKey('');
      setStatus(removeKey ? 'API key removed.' : 'Settings saved.');
      if (!removeKey && local) {
        try {
          await useStore.getState().refreshModels(provider.id);
        } catch (err) {
          setError(
            `Settings saved. Model discovery failed; saved/static models remain available. ${err instanceof Error ? err.message : ''}`,
          );
        }
      }
    } catch (err) {
      report(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="provider-settings"
      data-dirty={Boolean(
        key ||
        baseURL !== provider.baseURL ||
        model !== provider.defaultModel ||
        models !== provider.extraModels.join('\n'),
      )}
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <h3 className="provider-heading">{provider.name}</h3>
      <p className="provider-state">
        {provider.configured
          ? local
            ? 'Local endpoint configured'
            : 'API key saved'
          : 'Not connected'}
      </p>
      {local ? (
        <p className="muted">No API key needed. Use an installed local model.</p>
      ) : (
        <>
          <label htmlFor="api-key">API key</label>
          <input
            id="api-key"
            type="password"
            autoComplete="off"
            value={key}
            required={!provider.hasKey}
            placeholder={provider.hasKey ? 'Saved key — leave blank to keep' : 'Enter API key'}
            onChange={(e) => setKey(e.target.value)}
            disabled={busy}
            maxLength={512}
          />
        </>
      )}
      {(local || custom) && (
        <>
          <label htmlFor="provider-base-url">Base URL</label>
          <input
            id="provider-base-url"
            type="url"
            required
            value={baseURL}
            onChange={(e) => setBaseURL(e.target.value)}
            disabled={busy}
            placeholder={local ? 'http://localhost:11434' : 'https://your-provider.example/v1'}
          />
          {custom && (
            <p className="muted">
              OpenAI-compatible API root, including /v1 if needed (not /chat/completions).
            </p>
          )}
        </>
      )}
      <label htmlFor="provider-model">{custom ? 'Model name' : 'Default model'}</label>
      <ModelDropdown
        controlId="provider-model"
        label={custom ? 'Model name' : 'Default model'}
        className="settings-model-dropdown"
        value={{ provider: provider.id, model }}
        providers={[provider]}
        options={options}
        disabled={busy}
        onSelect={(_, id) => {
          setModel(id);
          return true;
        }}
        onAdd={(_, id) => {
          setModel(id);
          setModels((previous) =>
            [...new Set([...previous.split('\n').filter(Boolean), id])].join('\n'),
          );
          return true;
        }}
      />
      <div className="provider-actions essential-actions">
        <button className="primary" disabled={busy}>
          {busy ? 'Working…' : 'Save settings'}
        </button>
        {!local && provider.hasKey && (
          <button type="button" disabled={busy} onClick={() => void save(true)}>
            Remove API key
          </button>
        )}
      </div>
      <ModelTest
        provider={provider.id}
        model={model}
        savedSettings={JSON.stringify(provider)}
        disabled={
          busy || !provider.configured || Boolean(key.trim()) || baseURL !== provider.baseURL
        }
      />
      {status && (
        <p role="status" className="settings-feedback">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="error settings-feedback">
          {error}
        </p>
      )}
      <details className="settings-details">
        <summary>Setup instructions</summary>
        <ProviderSetup id={provider.id} />
      </details>
      <details className="settings-details">
        <summary>Models & advanced options</summary>
        <label htmlFor="provider-models">Additional models (one per line)</label>
        <textarea
          id="provider-models"
          rows={3}
          value={models}
          onChange={(e) => setModels(e.target.value)}
          disabled={busy}
        />
        <p className="muted">
          Catalogs update every 15 minutes without using keys. Only connected providers appear in
          the picker. Public listings do not guarantee account access or adapter compatibility.
        </p>
        <div className="provider-actions">
          {publicCatalog && (
            <button
              type="button"
              disabled={catalog.loading}
              onClick={() =>
                void useStore
                  .getState()
                  .refreshModelCatalog(true)
                  .catch(() => {})
              }
            >
              {catalog.loading ? 'Checking…' : 'Check for updates'}
            </button>
          )}
          {local && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                if (!baseURL.trim()) {
                  setError('Enter an Ollama base URL before testing the connection.');
                  return;
                }
                setBusy(true);
                setError('');
                setStatus('');
                try {
                  const response = await apiFetch('/api/providers/ollama/test', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ baseURL }),
                  });
                  const result = await response.json();
                  if (!response.ok) throw new Error(result.error);
                  setStatus(
                    `Connected to Ollama. ${result.models.length} installed model(s). Save settings to use this URL.`,
                  );
                } catch (err) {
                  report(err);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Test Connection
            </button>
          )}
          {provider.configured && (
            <button
              type="button"
              disabled={busy || discovery?.loading}
              onClick={async () => {
                setBusy(true);
                setError('');
                setStatus('');
                try {
                  await useStore.getState().refreshModels(provider.id);
                  setStatus('Model list refreshed from saved provider settings.');
                } catch (err) {
                  report(err);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {local ? 'Refresh models' : 'Fetch from saved API key'}
            </button>
          )}
        </div>
        {provider.configured && (
          <p className="connected">
            <CheckCircle2 size={16} /> {local ? 'Local endpoint configured' : 'API key saved'} ·{' '}
            {choices.length} model(s)
          </p>
        )}
        {publicCatalog && hasPublicCatalog(provider.id) && (
          <div className="muted model-discovery-status">
            <p>{catalogLabel(catalog, provider.id)}</p>
            {catalog.providers[provider.id] && (
              <a
                href={catalogSources[catalog.providers[provider.id]!.source].url}
                target="_blank"
                rel="noreferrer"
              >
                View public source
              </a>
            )}
            {(catalog.error || catalog.errors?.[provider.id]) && (
              <p>{catalog.error || catalog.errors?.[provider.id]}</p>
            )}
            {catalog.cacheError && <p>{catalog.cacheError}</p>}
          </div>
        )}
        {provider.configured && (
          <p className="muted model-discovery-status" title={discovery?.error}>
            {local || discovery?.checkedAt !== undefined
              ? modelDiscoveryLabel(discovery)
              : 'Saved-key listing is optional; public updates do not use your key.'}
            {discovery?.error && <> · {discovery.error}</>}
          </p>
        )}
      </details>
    </form>
  );
}

export function Help({
  initialTab = 'start',
  onClose,
  onTour,
  onPalette,
}: {
  initialTab?: 'start' | 'new';
  onClose: () => void;
  onTour?: () => void;
  onPalette?: () => void;
}) {
  const [tab, setTab] = useState<'start' | 'shortcuts' | 'new'>(initialTab);
  const [query, setQuery] = useState('');
  const groups = [
    {
      title: 'Navigation',
      items: [
        ['Ctrl / ⌘ K', 'Search nodes and commands'],
        ['Drag canvas', 'Pan the canvas'],
        ['Space + drag', 'Pan over cards'],
        ['/', 'Focus message composer'],
      ],
    },
    {
      title: 'Canvas',
      items: [
        ['Double-click canvas', 'Quick creation menu'],
        ['Ctrl / ⌘ + drag canvas', 'Draw a selection rectangle'],
        ['Shift + click', 'Add or remove a selected node'],
        ['Ctrl / ⌘ D', 'Duplicate selection'],
        ['Ctrl / ⌘ C / V', 'Copy / paste nodes within Branchboard'],
        ['Ctrl / ⌘ Z', 'Undo'],
        ['Ctrl / ⌘ Shift Z', 'Redo'],
        ['Delete / Backspace', 'Delete selection'],
        ['G', 'Toggle grid and snapping'],
      ],
    },
    {
      title: 'Writing',
      items: [
        ['T', 'Text selection mode (copy card text)'],
        ['Enter / Shift Enter', 'Send message / new line'],
      ],
    },
  ].map((group) => ({
    ...group,
    items: group.items.filter((item) => item.join(' ').toLowerCase().includes(query.toLowerCase())),
  }));
  return (
    <Modal title="Help" kind="help" className="help-dialog" onClose={onClose}>
      <div
        className="help-tabs"
        role="tablist"
        aria-label="Help sections"
        onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const order = ['start', 'shortcuts', 'new'] as const;
          const at = order.indexOf(tab);
          const next =
            event.key === 'Home'
              ? order[0]
              : event.key === 'End'
                ? order[order.length - 1]
                : order[(at + (event.key === 'ArrowRight' ? 1 : order.length - 1)) % order.length];
          setTab(next);
          document.getElementById(`help-tab-${next}`)?.focus();
        }}
      >
        {(['start', 'shortcuts', 'new'] as const).map((id) => (
          <button
            type="button"
            key={id}
            id={`help-tab-${id}`}
            role="tab"
            aria-selected={tab === id}
            aria-controls={`help-panel-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onClick={() => setTab(id)}
          >
            {id === 'start'
              ? 'Getting started'
              : id === 'shortcuts'
                ? 'Keyboard shortcuts'
                : "What's new"}
          </button>
        ))}
      </div>
      <div
        className="dialog-body"
        role="tabpanel"
        id={`help-panel-${tab}`}
        aria-labelledby={`help-tab-${tab}`}
        tabIndex={0}
      >
        {tab === 'start' ? (
          <div className="help-guide">
            {onTour && (
              <div className="help-tour">
                <p>New here? See where everything is in under a minute.</p>
                <button type="button" className="primary" onClick={onTour}>
                  Take the tour
                </button>
              </div>
            )}
            <section>
              <span>01</span>
              <h3>Connect a model</h3>
              <p>
                Open Models in the sidebar and add an API key for a provider. Keys are kept on the
                server, never in the browser. Pick the model for each message from the message bar.
              </p>
            </section>
            <section>
              <span>02</span>
              <h3>Ask your first question</h3>
              <p>
                Type in the message bar and press Enter. Every question becomes a card on the
                canvas, and the answer streams into it. Press / to jump to the message bar from
                anywhere.
              </p>
            </section>
            <section>
              <span>03</span>
              <h3>Branch instead of scrolling</h3>
              <p>
                Each card holds one question. Select an answered card and ask again to branch from
                it: the new card inherits that card&rsquo;s history, so you can explore alternatives
                side by side. You can also branch from any single message, or drop a card near
                another card&rsquo;s right edge to branch from it (Shift-drag only moves).
              </p>
            </section>
            <section>
              <span>04</span>
              <h3>Merge ideas</h3>
              <p>
                Select two cards (Shift-click) and ask in the message bar to merge them: the new
                card sees both histories. A note connected to a conversation becomes part of its
                context.
              </p>
            </section>
            <section>
              <span>05</span>
              <h3>Find anything</h3>
              <p>
                Press Ctrl / ⌘ K or the search bar to search canvases, cards and saved messages in
                one place. Start with &ldquo;&gt;&rdquo; to list commands only.
              </p>
            </section>
            <section>
              <span>06</span>
              <h3>Arrange the canvas</h3>
              <p>
                Drag the move handle in a card&rsquo;s bottom-right corner to move it, drag its
                edges or corners to resize, and drag across its text to select and copy it. Hold
                Space and drag to pan, scroll or pinch to zoom, and use Fit canvas or Auto-arrange
                to tidy up. Right-click a card or the canvas for more actions.
              </p>
            </section>
            <section>
              <span>07</span>
              <h3>Organize and keep your work</h3>
              <p>
                Group canvases into projects and folders, and star favorites. Canvases are saved in
                this browser: take snapshots, export Markdown, PNG or PDF, and keep a workspace
                backup before switching browsers. Import ChatGPT or Claude exports from Workspace
                tools.
              </p>
            </section>
            <section>
              <span>08</span>
              <h3>Make it yours</h3>
              <p>
                Choose a built-in palette or create your own: pick the background, card, text and
                accent colors for light and dark mode and save them under your own name. Find it in
                Settings under Appearance, or search for &ldquo;Create a color palette&rdquo;.
              </p>
              {onPalette && (
                <button type="button" className="text-button" onClick={onPalette}>
                  Create a color palette
                </button>
              )}
            </section>
            <section className="help-contribute" aria-labelledby="help-contribute-title">
              <span>
                <Github size={16} aria-hidden="true" />
              </span>
              <h3 id="help-contribute-title">Contribute or report a bug</h3>
              <p>
                Branchboard is open source. Found a bug or have an idea? Open an issue with the
                steps to reproduce it, what you expected and a screenshot if you can. To contribute,
                fork the repository, run <code>npm install</code> and <code>npm run dev</code>, and
                open a pull request with tests for your change.
              </p>
              <div className="help-links">
                <a
                  href="https://github.com/Cresol3127/branchboard/issues/new"
                  target="_blank"
                  rel="noreferrer"
                >
                  <Bug size={16} aria-hidden="true" />
                  Report a bug
                </a>
                <a
                  href="https://github.com/Cresol3127/branchboard"
                  target="_blank"
                  rel="noreferrer"
                >
                  <Github size={16} aria-hidden="true" />
                  View on GitHub
                </a>
              </div>
            </section>
            <p className="muted">
              Canvases are saved in this browser. Export a workspace backup before changing browsers
              or origins.
            </p>
          </div>
        ) : tab === 'new' ? (
          <div className="help-changelog">
            {releases.map((release) => (
              <section key={release.version}>
                <h3>
                  v{release.version}
                  {release.version === appVersion && <em>Current</em>}
                </h3>
                <ul>
                  {release.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <>
            <input
              aria-label="Search shortcuts"
              placeholder="Find a shortcut…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {groups
              .filter((group) => group.items.length)
              .map((group) => (
                <section className="shortcut-group" key={group.title}>
                  <h3>{group.title}</h3>
                  <dl className="shortcuts">
                    {group.items.map(([key, description]) => (
                      <div key={key}>
                        <dt>{description}</dt>
                        <dd>
                          <kbd>{key}</kbd>
                        </dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            {!groups.some((group) => group.items.length) && (
              <p role="status">No matching shortcuts.</p>
            )}
            <p className="muted">Canvas shortcuts are inactive while typing or using a dialog.</p>
          </>
        )}
      </div>
    </Modal>
  );
}
