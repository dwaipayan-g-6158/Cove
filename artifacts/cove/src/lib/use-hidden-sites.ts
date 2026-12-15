import { useQueryClient } from "@tanstack/react-query";
import { blockSearchDomain, getListBlockedDomainsQueryKey, unblockSearchDomain, useListBlockedDomains } from "@workspace/api-client-react";
import { searchIndex } from "@/lib/search/index-store";

/** The user's hidden sites, with hide/show that keep every search view in step. */
export function useHiddenSites() {
  const qc = useQueryClient();
  const list = useListBlockedDomains();
  // Spotlight searches an on-device copy it trusts for 30s, so ask the server for a fresh one right away.
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: getListBlockedDomainsQueryKey() }),
    qc.invalidateQueries({ queryKey: ["/api/search"] }),
    searchIndex.refresh(),
  ]);
  return {
    hidden: list.data ?? [],
    loaded: list.isSuccess,
    /** Accepts a pasted address; the server reduces it to a bare domain and rejects what is not one. */
    hide: async (domain: string) => { await blockSearchDomain({ domain }); await refresh(); },
    show: async (domain: string) => { await unblockSearchDomain(domain); await refresh(); },
  };
}
