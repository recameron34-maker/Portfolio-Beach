import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Menu,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from '@fluentui/react-components';
import { TextFontSize20Regular } from '@fluentui/react-icons';
import { TEXT_SIZES, onTextSize, setTextSize, textSize } from '../app/text-size.js';

/**
 * How large the words are, for whoever sits here (decision 0045). It stands on every page, by its
 * name: a person who needs larger text should not have to look for it. The page changes at once,
 * behind the open menu, so the sizes can be tried one after another.
 */
export function TextSize(): ReactNode {
  const chosen = useSyncExternalStore(onTextSize, textSize);
  return (
    <Menu
      persistOnItemClick
      checkedValues={{ size: [chosen] }}
      onCheckedValueChange={(_event, { checkedItems }) => {
        const size = TEXT_SIZES.find((s) => s.key === checkedItems[0]);
        if (size !== undefined) setTextSize(size.key);
      }}
    >
      <MenuTrigger disableButtonEnhancement>
        <Button
          size="small"
          appearance="subtle"
          className="pb-text-size"
          icon={<TextFontSize20Regular />}
          title="Text size"
        >
          <span className="pb-topbar-word">Text size</span>
        </Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {TEXT_SIZES.map((size) => (
            <MenuItemRadio key={size.key} name="size" value={size.key}>
              {size.name}
            </MenuItemRadio>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
