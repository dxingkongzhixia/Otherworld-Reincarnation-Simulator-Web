/**
 * ADR-0125 E5 world-runtime contract constants (classic script + IIFE, no build).
 *
 * This file is data only. It is the shared source for the host runtime layer, the
 * sandbox adapter and the official SDK copy; JSON Schemas under contracts/ are the
 * normative wire shapes and are cross-checked against these values by
 * tools/test_extension_contracts.mjs.
 */
(() => {
  const ERROR_CODES = Object.freeze([
    'WORLD_UNAVAILABLE',
    'RUNTIME_HANDSHAKE_TIMEOUT',
    'RUNTIME_TIMEOUT',
    'RUNTIME_PROTOCOL_ERROR',
    'RUNTIME_CRASHED',
    'RUNTIME_DISPOSED',
    'RUNTIME_MESSAGE_TOO_LARGE',
    'RUNTIME_RATE_LIMITED',
    'RUN_SNAPSHOT_TOO_LARGE',
    'RUN_SNAPSHOT_INVALID',
    'RUN_RESTORE_FAILED',
    'RUN_SNAPSHOT_VERSION_UNSUPPORTED',
    'PLUGIN_NOT_INSTALLED',
    'PLUGIN_DISABLED',
    'PLUGIN_VERSION_INCOMPATIBLE',
    'PLUGIN_API_INCOMPATIBLE',
    'SDK_VERSION_INCOMPATIBLE',
    'PLUGIN_WORLD_NOT_FOUND',
    'PLUGIN_PERMISSION_DENIED',
    'PLUGIN_STORAGE_QUOTA_EXCEEDED',
    'PLUGIN_STORAGE_INVALID',
    'PLUGIN_STORAGE_ERROR',
    'PLUGIN_NETWORK_DENIED',
    'PLUGIN_NETWORK_TIMEOUT',
    'PLUGIN_NETWORK_ERROR',
    'PLUGIN_PACKAGE_INVALID',
    'PLUGIN_PACKAGE_TOO_LARGE',
    'PLUGIN_PACKAGE_TOO_MANY_FILES',
    'PLUGIN_PACKAGE_RATIO_EXCEEDED',
    'PLUGIN_PACKAGE_PATH_INVALID',
    'PLUGIN_PACKAGE_TYPE_DENIED',
    'PLUGIN_PACKAGE_HASH_MISMATCH',
    'PLUGIN_PACKAGE_ENTRY_MISSING',
    'PLUGIN_PACKAGE_DUPLICATE_ENTRY',
    'PLUGIN_PACKAGE_CONFLICT',
    'PLUGIN_MANIFEST_INVALID',
    'PLUGIN_WORLD_CONFLICT',
    'PLUGIN_LIBRARY_ERROR',
    'UNKNOWN_METHOD',
    'CAPABILITY_NOT_GRANTED',
    'CHECKPOINT_REJECTED',
  ]);

  const WRP_TYPES = Object.freeze([
    'runtime.init',
    'runtime.ready',
    'runtime.dispose',
    'runtime.start',
    'runtime.restore',
    'runtime.serialize',
    'runtime.dispatch',
    'runtime.result',
    'host.resize',
    'host.visibility',
    'host.result',
    'run.update',
    'run.checkpoint',
    'run.finish',
    'run.exit',
    'host.storage.get',
    'host.storage.set',
    'host.net.request',
    'host.notify',
    'host.metaSummary',
    'host.talentPool',
    'host.bondTalentIds',
    // M5 slot surface: widget geometry reports as its own type so world run.update keeps
    // the frozen view/snapshot/summary contract exactly.
    'slot.metrics',
    // M5 heartbeat: host pings a live surface; the SDK slot bootstrap answers pong on the
    // same envelope checks as every other WRP message.
    'runtime.ping',
    'runtime.pong',
  ]);

  const contract = {
    apiVersion: 2,
    worldRuntimeVersion: 1,
    wrpVersion: 2,
    sdkVersion: '2.0.0',
    phases: Object.freeze(['setup', 'playing', 'ended', 'error']),
    flows: Object.freeze(['standard', 'custom']),
    uiModes: Object.freeze(['host', 'custom']),
    commands: Object.freeze(['choose', 'proceed', 'giveUp', 'setup', 'custom']),
    runtimeMethods: Object.freeze(['start', 'restore', 'dispatch', 'serialize', 'dispose']),
    wrpTypes: WRP_TYPES,
    errorCodes: ERROR_CODES,
    limits: Object.freeze({
      messageMaxBytes: 262144,
      snapshotMaxBytes: 524288,
      handshakeTimeoutMs: 10000,
      requestTimeoutMs: 15000,
      checkpointTimeoutMs: 15000,
      checkpointInFlight: 1,
      rateLimitPerSecond: 60,
      rateBurst: 120,
      heartbeatIntervalMs: 2000,
      heartbeatMisses: 3,
      maxLogEntries: 1000,
      maxChoices: 8,
    }),
  };

  if (typeof window !== 'undefined') window.IsekaiRuntimeContract = Object.freeze(contract);
  if (typeof globalThis !== 'undefined') globalThis.IsekaiRuntimeContract = Object.freeze(contract);
})();
