import type { PositioningConfigurationFn } from '@fluentui/react-components';

/**
 * Where what opens is put, for the whole app. A list of a field opens under it, or over it where
 * there is more room, and is cut to that room and scrolls there. As the kit has it, a list that fits
 * on neither side opens beside its field: over the other fields of a panel, or at the far end of
 * the page. The larger the text, the more often that is. Over its field it starts where the field
 * starts, as it does under it: from the middle, the kit draws it off the edge of a phone for a
 * moment, and the page moves.
 */
export const place: PositioningConfigurationFn = ({ container, options }) =>
  container.classList.contains('fui-Listbox')
    ? { ...options, fallbackPositions: ['above-start'] }
    : options;
