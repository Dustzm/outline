import { observer } from "mobx-react";
import { DocumentIcon, EditIcon, PlusIcon, TableIcon } from "outline-icons";
import { useTranslation } from "react-i18next";
import { TeamPreference } from "@shared/types";
import type Collection from "~/models/Collection";
import { Action, Separator } from "~/components/Actions";
import Button from "~/components/Button";
import Tooltip from "~/components/Tooltip";
import usePolicy from "~/hooks/usePolicy";
import CollectionMenu from "~/menus/CollectionMenu";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import {
  collectionEditPath,
  collectionPath,
  newDocumentPath,
  newTablePath,
} from "~/utils/routeHelpers";
import useCurrentUser from "~/hooks/useCurrentUser";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import type { SidebarContextType } from "~/components/Sidebar/components/SidebarContext";
import { CollectionTab } from "./Navigation";
import lazyWithRetry from "~/utils/lazyWithRetry";
import history from "~/utils/history";
import RegisterKeyDown from "~/components/RegisterKeyDown";
import { useCallback, useMemo } from "react";
import { createInternalLinkAction } from "~/actions";
import { DocumentSection } from "~/actions/sections";
import { useMenuAction } from "~/hooks/useMenuAction";

const ShareButton = lazyWithRetry(() => import("./ShareButton"));

type Props = {
  /** The collection for which to render actions */
  collection: Collection;
  /** Whether the collection is in editing mode */
  isEditing: boolean;
  /** Contextual information for the sidebar */
  sidebarContext: SidebarContextType;
};

function Actions({ collection, isEditing, sidebarContext }: Props) {
  const { t } = useTranslation();
  const can = usePolicy(collection);
  const user = useCurrentUser();
  const team = useCurrentTeam();
  const tableEnabled = !!team.getPreference(TeamPreference.TableBeta);
  const newActions = useMemo(
    () => {
      const nextActions = [
        createInternalLinkAction({
          name: t("New document"),
          section: DocumentSection,
          icon: <DocumentIcon />,
          to: newDocumentPath(collection.id),
        }),
      ];

      if (tableEnabled) {
        nextActions.push(
          createInternalLinkAction({
              name: t("New table"),
              section: DocumentSection,
              icon: <TableIcon />,
              to: newTablePath(collection.id),
            })
        );
      }

      return nextActions;
    },
    [collection.id, t, tableEnabled]
  );
  const newRootAction = useMenuAction(newActions);

  const goToEdit = useCallback(() => {
    history.push({
      pathname: collectionEditPath(collection),
      state: { sidebarContext },
    });
  }, [collection, sidebarContext]);

  const goBack = useCallback(() => {
    history.push({
      pathname: collectionPath(collection, CollectionTab.Overview),
      state: { sidebarContext },
    });
  }, [collection, sidebarContext]);

  return (
    <>
      {(!isEditing || !user?.separateEditMode) && (
        <Action>
          <ShareButton collection={collection} />
        </Action>
      )}
      {!isEditing && user?.separateEditMode && (
        <Action>
          <RegisterKeyDown trigger="e" handler={goToEdit} />
          <Tooltip
            content={t("Edit collection")}
            shortcut="e"
            placement="bottom"
          >
            <Button icon={<EditIcon />} onClick={goToEdit} neutral>
              {t("Edit")}
            </Button>
          </Tooltip>
        </Action>
      )}
      {isEditing && user?.separateEditMode && (
        <Action>
          <RegisterKeyDown trigger="Escape" handler={goBack} />
          <Button onClick={goBack}>{t("Done editing")}</Button>
        </Action>
      )}
      {can.createDocument && (
        <>
          <Action>
            <Tooltip
              content={t("New document")}
              shortcut="n"
              placement="bottom"
            >
              <DropdownMenu
                action={newRootAction}
                align="end"
                ariaLabel={t("New")}
              >
                <Button
                  disabled={!collection}
                  icon={<PlusIcon />}
                  neutral={isEditing}
                >
                  {t("New doc")}
                </Button>
              </DropdownMenu>
            </Tooltip>
          </Action>
          <Separator />
        </>
      )}
      <Action>
        <CollectionMenu collection={collection} align="end" neutral />
      </Action>
    </>
  );
}

export default observer(Actions);
