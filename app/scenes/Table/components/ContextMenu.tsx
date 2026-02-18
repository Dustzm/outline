import { observer } from "mobx-react";
import * as React from "react";
import useMobile from "~/hooks/useMobile";
import {
  Menu,
  MenuButton,
  MenuContent,
  MenuSeparator,
  MenuTrigger,
} from "~/components/primitives/Menu";
import { MenuProvider } from "~/components/primitives/Menu/MenuContext";

export interface TableContextMenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  disabled?: boolean;
  dangerous?: boolean;
  separatorBefore?: boolean;
}

type Props = {
  ariaLabel: string;
  items: TableContextMenuItem[];
  children: React.ReactNode;
};

/**
 * Lightweight context menu wrapper for table grid surfaces.
 *
 * @param props Component props.
 * @returns Wrapped trigger with context menu content.
 */
function TableContextMenu({ ariaLabel, items, children }: Props) {
  const isMobile = useMobile();

  if (isMobile || items.length === 0) {
    return <>{children}</>;
  }

  return (
    <MenuProvider variant="context">
      <Menu>
        <MenuTrigger aria-label={ariaLabel}>{children}</MenuTrigger>
        <MenuContent aria-label={ariaLabel}>
          {items.map((item) => (
            <React.Fragment key={item.id}>
              {item.separatorBefore && <MenuSeparator />}
              <MenuButton
                label={item.label}
                onClick={() => item.onSelect()}
                disabled={item.disabled}
                dangerous={item.dangerous}
              />
            </React.Fragment>
          ))}
        </MenuContent>
      </Menu>
    </MenuProvider>
  );
}

export default observer(TableContextMenu);
