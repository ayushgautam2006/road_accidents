import { Settings, type ISettings } from '../models/Settings.js';

export interface SettingsValues {
  notificationRadiusKm: number;
  incidentExpiryHours: number;
  confirmationsThreshold: number;
  denialsThreshold: number;
  shadowBanTrustThreshold: number;
}

const DEFAULT_SETTINGS: SettingsValues = {
  notificationRadiusKm: 10,
  incidentExpiryHours: 24,
  confirmationsThreshold: 3,
  denialsThreshold: 3,
  shadowBanTrustThreshold: 15,
};

const CACHE_TTL_MS = 30_000;
let cachedSettings: SettingsValues | null = null;
let cacheExpiresAt = 0;

export function invalidateSettingsCache(): void {
  cachedSettings = null;
  cacheExpiresAt = 0;
}

export async function getSettings(): Promise<SettingsValues> {
  const now = Date.now();
  if (cachedSettings && now < cacheExpiresAt) {
    return cachedSettings;
  }

  try {
    let doc = await Settings.findOne({ key: 'global' }).lean<ISettings | null>();
    if (!doc) {
      const created = await Settings.create({ key: 'global', ...DEFAULT_SETTINGS });
      doc = created.toObject();
    }

    cachedSettings = {
      notificationRadiusKm: doc.notificationRadiusKm,
      incidentExpiryHours: doc.incidentExpiryHours,
      confirmationsThreshold: doc.confirmationsThreshold,
      denialsThreshold: doc.denialsThreshold,
      shadowBanTrustThreshold: doc.shadowBanTrustThreshold,
    };
    cacheExpiresAt = now + CACHE_TTL_MS;
    return cachedSettings;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function updateSettings(
  updates: Partial<SettingsValues>
): Promise<{ before: SettingsValues; after: SettingsValues }> {
  const before = await getSettings();
  const doc = await Settings.findOneAndUpdate(
    { key: 'global' },
    { $set: updates },
    { new: true, upsert: true, runValidators: true }
  );

  invalidateSettingsCache();

  const after: SettingsValues = {
    notificationRadiusKm: doc.notificationRadiusKm,
    incidentExpiryHours: doc.incidentExpiryHours,
    confirmationsThreshold: doc.confirmationsThreshold,
    denialsThreshold: doc.denialsThreshold,
    shadowBanTrustThreshold: doc.shadowBanTrustThreshold,
  };
  cachedSettings = after;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;

  return { before, after };
}
