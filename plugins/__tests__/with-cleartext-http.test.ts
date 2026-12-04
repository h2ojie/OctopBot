import type {
  AndroidManifest,
  ConfigPlugin,
  ExportedConfig,
  ExportedConfigWithProps,
  InfoPlist,
  ModProps,
} from 'expo/config-plugins';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const withCleartextHttp = require('../with-cleartext-http') as ConfigPlugin;

function baseModRequest<T>(platform: 'android' | 'ios', modName: string): ModProps<T> {
  return {
    projectRoot: '.',
    platformProjectRoot: `./${platform}`,
    modName,
    platform,
    introspect: false,
  };
}

function runPlugin(): ExportedConfig {
  return withCleartextHttp({
    name: 'Octop',
    slug: 'OctopBot',
  });
}

describe('withCleartextHttp', () => {
  it('sets android:usesCleartextTraffic="true" on the main application while preserving other attributes', async () => {
    const config = runPlugin();
    const manifestMod = config.mods?.android?.manifest;
    expect(manifestMod).toBeDefined();

    const manifest: AndroidManifest = {
      manifest: {
        $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
        queries: [],
        application: [
          {
            $: {
              'android:name': '.MainApplication',
              'android:allowBackup': 'false',
            },
          },
        ],
      },
    };

    const payload: ExportedConfigWithProps<AndroidManifest> = {
      ...config,
      modResults: manifest,
      modRequest: baseModRequest<AndroidManifest>('android', 'manifest'),
      modRawConfig: { name: 'Octop', slug: 'OctopBot' },
    };

    const updated = await manifestMod!(payload);
    const app = updated.modResults.manifest.application?.[0];
    expect(app?.$['android:usesCleartextTraffic']).toBe('true');
    expect(app?.$['android:name']).toBe('.MainApplication');
    expect(app?.$['android:allowBackup']).toBe('false');
  });

  it('sets NSAppTransportSecurity.NSAllowsArbitraryLoads=true when ATS config is absent', async () => {
    const config = runPlugin();
    const infoPlistMod = config.mods?.ios?.infoPlist;
    expect(infoPlistMod).toBeDefined();

    const infoPlist: InfoPlist = {};
    const payload: ExportedConfigWithProps<InfoPlist> = {
      ...config,
      modResults: infoPlist,
      modRequest: baseModRequest<InfoPlist>('ios', 'infoPlist'),
      modRawConfig: { name: 'Octop', slug: 'OctopBot' },
    };

    const updated = await infoPlistMod!(payload);
    expect(updated.modResults.NSAppTransportSecurity).toEqual({
      NSAllowsArbitraryLoads: true,
    });
  });

  it('strips conflicting ATS keys while preserving NSExceptionDomains', async () => {
    const config = runPlugin();
    const infoPlistMod = config.mods?.ios?.infoPlist;
    expect(infoPlistMod).toBeDefined();

    const infoPlist: InfoPlist = {
      NSAppTransportSecurity: {
        NSAllowsLocalNetworking: false,
        NSAllowsArbitraryLoadsInWebContent: true,
        NSAllowsArbitraryLoadsForMedia: false,
        NSExceptionDomains: {
          'example.com': {
            NSIncludesSubdomains: true,
          },
        },
      },
    };
    const payload: ExportedConfigWithProps<InfoPlist> = {
      ...config,
      modResults: infoPlist,
      modRequest: baseModRequest<InfoPlist>('ios', 'infoPlist'),
      modRawConfig: { name: 'Octop', slug: 'OctopBot' },
    };

    const updated = await infoPlistMod!(payload);
    expect(updated.modResults.NSAppTransportSecurity).toEqual({
      NSAllowsArbitraryLoads: true,
      NSExceptionDomains: {
        'example.com': {
          NSIncludesSubdomains: true,
        },
      },
    });
  });
});
