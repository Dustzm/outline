import { observer } from "mobx-react";
import { DocumentIcon, PlusIcon, TableIcon } from "outline-icons";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { TeamPreference } from "@shared/types";
import Button from "~/components/Button";
import Tooltip from "~/components/Tooltip";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import { createInternalLinkAction } from "~/actions";
import { DocumentSection } from "~/actions/sections";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import { useMenuAction } from "~/hooks/useMenuAction";
import usePolicy from "~/hooks/usePolicy";
import { newDocumentPath, newTablePath } from "~/utils/routeHelpers";

function NewDocumentMenu() {
  const { t } = useTranslation();
  const team = useCurrentTeam();
  const can = usePolicy(team);
  const tableEnabled = !!team.getPreference(TeamPreference.TableBeta);

  const actions = useMemo(
    () => {
      const nextActions = [
        createInternalLinkAction({
          name: t("New document"),
          section: DocumentSection,
          icon: <DocumentIcon />,
          to: newDocumentPath(),
        }),
      ];

      if (tableEnabled) {
        nextActions.push(
          createInternalLinkAction({
            name: t("New table"),
            section: DocumentSection,
            icon: <TableIcon />,
            to: newTablePath(),
          })
        );
      }

      return nextActions;
    },
    [t, tableEnabled]
  );
  const rootAction = useMenuAction(actions);

  if (!can.createDocument) {
    return null;
  }

  return (
    <Tooltip content={t("New document")} shortcut="n" placement="bottom">
      <DropdownMenu action={rootAction} align="end" ariaLabel={t("New")}>
        <Button icon={<PlusIcon />}>{t("New doc")}</Button>
      </DropdownMenu>
    </Tooltip>
  );
}

export default observer(NewDocumentMenu);
