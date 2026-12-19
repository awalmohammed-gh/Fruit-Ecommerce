/**
 * useFormState: reports a settings form's unsaved and saving state to the Account settings page, which warns before
 * leaving with unsaved changes. Module: hooks. FormState is the callback type the forms receive.
 */
import { useEffect } from 'react';
export type FormState = (dirty: boolean, busy: boolean) => void;
export function useFormState(dirty: boolean, busy: boolean, onState: FormState) {
  useEffect(() => onState(dirty, busy), [dirty, busy, onState]);
}
