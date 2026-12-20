import fs from 'node:fs';
import path from 'node:path';
import { ConfigurationError } from '../errors.js';

const PROFILE_KEY = /^[a-z0-9_]+$/;

export type LoadedProfile = {
  key: string;
  version: string;
  text: string;
};

export function assertProfileApproved(approval: string | null | undefined): void {
  const value = approval?.trim() ?? '';
  if (!value) {
    throw new ConfigurationError('MISSING_PROFILE_APPROVAL', 'Profile approval is missing from account configuration');
  }
  if (value !== 'approved') {
    throw new ConfigurationError(
      'PROFILE_NOT_APPROVED',
      'This creator profile is not approved for production use',
    );
  }
}

export function loadCreatorProfile(profileRoot: string, profileKey: string | null | undefined): LoadedProfile {
  const key = profileKey?.trim() ?? '';
  if (!key) {
    throw new ConfigurationError('MISSING_PROFILE_KEY', 'Profile key is missing from account configuration');
  }
  if (!PROFILE_KEY.test(key) || key === 'model_profile_template') {
    throw new ConfigurationError('INVALID_PROFILE_KEY', 'Profile key does not match one creator profile file');
  }
  const root = path.resolve(profileRoot);
  const full = path.resolve(root, `${key}.md`);
  if (full !== path.join(root, `${key}.md`)) {
    throw new ConfigurationError('INVALID_PROFILE_KEY', 'Profile key escapes the profile directory');
  }
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new ConfigurationError('PROFILE_NOT_FOUND', 'No creator profile file matches the account profile key');
  }
  const raw = fs.readFileSync(full, 'utf8');
  const text = raw
    .split('\n')
    .filter((line) => !/^Source for operator review\b/i.test(line.trim()))
    .join('\n')
    .trim();
  const versionMatch = raw.match(/Version\s+([0-9.]+)/i);
  return { key, version: versionMatch?.[1] ?? 'unversioned', text };
}
