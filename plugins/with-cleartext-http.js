const { AndroidConfig, withAndroidManifest, withInfoPlist } = require('expo/config-plugins');

/**
 * Allows cleartext HTTP and WS traffic on both Android and iOS so users can
 * connect to self-hosted Octop backends over LAN or public IP + port.
 */
function withCleartextHttp(config) {
  config = withAndroidManifest(config, modConfig => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    app.$['android:usesCleartextTraffic'] = 'true';
    return modConfig;
  });

  config = withInfoPlist(config, modConfig => {
    const existing = modConfig.modResults.NSAppTransportSecurity;
    const ats =
      existing && typeof existing === 'object' && !Array.isArray(existing) ? { ...existing } : {};

    // iOS 10+ silently ignores NSAllowsArbitraryLoads whenever any of these
    // finer-grained keys is present (even when set to false), and Expo's
    // default iOS template ships NSAllowsLocalNetworking: true.
    delete ats.NSAllowsLocalNetworking;
    delete ats.NSAllowsArbitraryLoadsInWebContent;
    delete ats.NSAllowsArbitraryLoadsForMedia;
    ats.NSAllowsArbitraryLoads = true;

    modConfig.modResults.NSAppTransportSecurity = ats;
    return modConfig;
  });

  return config;
}

module.exports = withCleartextHttp;
