import { FlatCompat } from '@eslint/eslintrc';
import { defineConfig } from 'eslint/config';

// eslint-config-next@15 ships classic eslintrc presets (aligned with
// next@15 — F-16); FlatCompat adapts them for ESLint 9 flat config.
const compat = new FlatCompat({ baseDirectory: import.meta.dirname });

export default defineConfig([...compat.extends('next')]);
