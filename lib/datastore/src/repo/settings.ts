import type { Store } from "../client";
import { q } from "../zcql";
import { T } from "../tables";

export type UserSettings = {
  rowId: string;
  userId: string;
  prefs: Record<string, unknown>;
  aiProvider: string | null;
  aiModel: string | null;
  aiKeyEncrypted: string | null;
  aiKeyHint: string | null;
  lastAutoSnapshotAt: Date | null;
  updatedAt: Date;
};

type Raw = Record<string, unknown>;
const d = (v: unknown): Date | null => (v ? new Date(String(v)) : null);
const s = (v: unknown): string | null => (v == null || v === "" ? null : String(v));

function toSettings(r: Raw): UserSettings {
  return {
    rowId: String(r.id),
    userId: String(r.user_key),
    prefs: (r.prefs as Record<string, unknown> | null) ?? {},
    aiProvider: s(r.ai_provider),
    aiModel: s(r.ai_model),
    aiKeyEncrypted: s(r.ai_key_encrypted),
    aiKeyHint: s(r.ai_key_hint),
    lastAutoSnapshotAt: d(r.last_auto_snapshot_at),
    updatedAt: d(r.updated_at) ?? new Date(0),
  };
}

export type SettingsPatch = Partial<Omit<UserSettings, "rowId" | "userId" | "updatedAt">>;

export const userSettings = {
  /** Fetch the row, creating it on first use (user_key is unique, so a racing insert just re-reads). */
  async get(st: Store, userKey: string): Promise<UserSettings> {
    const where = `user_key = ${q(userKey)}`;
    const row = await st.first(T.userSettings, where);
    if (row) return toSettings(row);
    try {
      return toSettings(await st.insert(T.userSettings, { user_key: userKey, prefs: {}, updated_at: new Date() }));
    } catch (err) {
      const again = await st.first(T.userSettings, where);
      if (again) return toSettings(again);
      throw err;
    }
  },
  async update(st: Store, row: UserSettings, p: SettingsPatch): Promise<UserSettings> {
    const r = await st.update(T.userSettings, row.rowId, {
      prefs: p.prefs,
      ai_provider: p.aiProvider,
      ai_model: p.aiModel,
      ai_key_encrypted: p.aiKeyEncrypted,
      ai_key_hint: p.aiKeyHint,
      last_auto_snapshot_at: p.lastAutoSnapshotAt,
      updated_at: new Date(),
    });
    return toSettings({ ...r, user_key: row.userId });
  },
};
