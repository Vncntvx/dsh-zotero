import { createContext } from 'react'
import {
  DEFAULT_READER_TRANSLATION_PREFERENCES,
  type ReaderTranslationPreferences,
} from '../../contract.ts'

export const ReaderTranslationPreferencesContext = createContext<ReaderTranslationPreferences>(
  DEFAULT_READER_TRANSLATION_PREFERENCES,
)
