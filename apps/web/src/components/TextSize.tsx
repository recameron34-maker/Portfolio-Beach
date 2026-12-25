import { useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  Button,
  Menu,
  MenuDivider,
  MenuItem,
  MenuItemRadio,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from '@fluentui/react-components';
import { TextFontSize20Regular } from '@fluentui/react-icons';
import { useNavigate } from '@tanstack/react-router';
import { PREFERENCES_LINK } from '../app/nav.js';
import { TEXT_SIZES, onTextSize, setTextSize, textSize } from '../app/text-size.js';

/**
 * How large the words are, for whoever sits here (decision 0045). It stands on every page, by its
 * name: a person who needs larger text should not have to look for it. The page changes at once,
 * behind the open menu, so the sizes can be tried one after another. Its last line leads to
 * everything else a person can change about the portal; `onLeave` closes what the menu stands in.
 */
export function TextSize({ onLeave }: { onLeave?: () => void }): ReactNode {
  const chosen = useSyncExternalStore(onTextSize, textSize);
  const navigate = useNavigate();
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
          <MenuDivider />
          <MenuItem
            persistOnClick={false}
            onClick={() => {
              onLeave?.();
              void navigate({ to: PREFERENCES_LINK.to });
            }}
          >
            All preferences
          </MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
