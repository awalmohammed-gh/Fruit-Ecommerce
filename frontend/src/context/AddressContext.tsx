/**
 * AddressContext: the signed-in shopper's saved delivery addresses (context provider). Module: context; provided once
 * in App and used through hooks/useAddresses.ts by the Addresses page and checkout.
 *
 * Loads the list only once a page asks for it, and creates, updates, deletes and sets the default address.
 * Data isolation: the list belongs to one shopper. When the account changes (or signs out) it empties at once, and an
 * answer or a change that finishes for the previous shopper is dropped. The server checks every address's owner.
 * API: addressesApi (GET/POST/PATCH/DELETE /api/addresses).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  addressesApi,
  type AddressInput,
  type AddressResponse,
  type SavedAddress,
} from "../frontApisRoute/addresses";
import { useCustomerAuth } from "./CustomerAuthContext";
import { errorMessage } from "../components/toast/toast";
interface AddressContextType {
  addresses: SavedAddress[];
  loading: boolean;
  saving: boolean;
  error: string | null;
  refresh: () => void;
  /** Resolves with the address it created (null if the shopper signed out meanwhile). */
  createAddress: (input: AddressInput) => Promise<SavedAddress | null>;
  updateAddress: (id: string, input: AddressInput) => Promise<void>;
  deleteAddress: (id: string) => Promise<void>;
  setDefaultAddress: (id: string) => Promise<void>;
}
const AddressContext = createContext<(AddressContextType & { requestAddresses: () => void }) | undefined>(undefined);
export function AddressProvider({ children }: { children: ReactNode }) {
  const { user } = useCustomerAuth();
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const userId = user?._id;
  const [loading, setLoading] = useState(!!userId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [requestedOwner, setRequestedOwner] = useState<string>();
  const requestAddresses = useCallback(() => {
    if (userId) setRequestedOwner(userId);
  }, [userId]);
  const mutationPending = useRef(false);
  // Another shopper (or none) starts with an empty list. Only this state resets: the pages below keep theirs,
  // so signing in doesn't reset the page (or a pending Add to Cart).
  const [listOwner, setListOwner] = useState(userId);
  if (listOwner !== userId) {
    setListOwner(userId);
    setAddresses([]);
    setRequestedOwner(undefined);
    setError(null);
    setLoading(!!userId);
  }
  const currentOwner = useRef(userId);
  useEffect(() => { currentOwner.current = userId; }, [userId]);
  useEffect(() => {
    if (!userId || requestedOwner !== userId) return;
    let active = true;
    addressesApi
      .list()
      .then(({ addresses }) => {
        if (active) {
          setAddresses(addresses);
          setError(null);
        }
      })
      .catch((error: unknown) => {
        if (active)
          setError(
            errorMessage(error, "Unable to load addresses"),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, requestedOwner, attempt]);
  // Resolves with the shopper's updated list, or null when they signed out (or switched) before it finished.
  const mutate = async (request: () => Promise<AddressResponse>): Promise<SavedAddress[] | null> => {
    if (mutationPending.current)
      throw new Error("Please wait for the current address change to finish");
    mutationPending.current = true;
    setSaving(true);
    const owner = userId;
    try {
      const result = await request();
      // A change that finishes after the shopper signed out (or switched) doesn't show up in the next list.
      if (currentOwner.current !== owner) return null;
      setAddresses(result.addresses);
      setError(null);
      return result.addresses;
    } finally {
      mutationPending.current = false;
      setSaving(false);
    }
  };
  return (
    <AddressContext.Provider
      value={{
        addresses,
        loading: loading || (!!userId && requestedOwner !== userId),
        requestAddresses,
        saving,
        error,
        refresh: () => {
          setLoading(true);
          setAttempt((value) => value + 1);
        },
        // The server answers with the whole list; the new address is the one that wasn't there before (the
        // newest, if another tab added one too).
        createAddress: async (input) => {
          const before = new Set(addresses.map((address) => address._id));
          const list = await mutate(() => addressesApi.create(input));
          return list?.filter((address) => !before.has(address._id)).at(-1) ?? null;
        },
        updateAddress: async (id, input) => { await mutate(() => addressesApi.update(id, input)); },
        deleteAddress: async (id) => { await mutate(() => addressesApi.remove(id)); },
        setDefaultAddress: async (id) => { await mutate(() => addressesApi.setDefault(id)); },
      }}
    >
      {children}
    </AddressContext.Provider>
  );
}
// eslint-disable-next-line react-refresh/only-export-components
export function useAddressContext(needed = true): AddressContextType {
  const context = useContext(AddressContext);
  if (!context)
    throw new Error("useAddresses must be used within AddressProvider");
  const { requestAddresses } = context;
  useEffect(() => { if (needed) requestAddresses(); }, [needed, requestAddresses]);
  return context;
}
