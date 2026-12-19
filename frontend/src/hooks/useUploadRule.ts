/**
 * useUploadRule(category): the formats and size limit an upload form shows and checks before sending a file.
 * Module: hooks; used by every upload field (admin, seller workspace, seller onboarding, account settings).
 *
 * Starts with the server's defaults (utils/uploadRules.ts) and switches to the server's live rules once
 * GET /api/uploads/policies answers (asked once per page load and shared by every field). If that request fails the
 * defaults stay; the server checks every file in any case.
 */
import { useEffect, useState } from "react";
import { apiRequest } from "../frontApisRoute/client";
import { DEFAULT_UPLOAD_RULES, mergeUploadRules, type UploadCategory, type UploadRule } from "../utils/uploadRules";

let live: Record<UploadCategory, UploadRule> | null = null;
let loading: Promise<Record<UploadCategory, UploadRule>> | null = null;

function loadRules() {
  loading ??= apiRequest<unknown>("/uploads/policies")
    .then((policies) => (live = mergeUploadRules(policies)))
    .catch(() => { loading = null; return DEFAULT_UPLOAD_RULES; });
  return loading;
}

export function useUploadRule(category: UploadCategory): UploadRule {
  const [rules, setRules] = useState(live ?? DEFAULT_UPLOAD_RULES);
  useEffect(() => {
    let current = true;
    if (!live) void loadRules().then((next) => { if (current) setRules(next); });
    return () => { current = false; };
  }, []);
  return rules[category];
}
