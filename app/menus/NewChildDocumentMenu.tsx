import { observer } from "mobx-react";
import * as React from "react";
import { DocumentIcon, PlusIcon, TableIcon } from "outline-icons";
import { useTranslation, Trans } from "react-i18next";
import { TeamPreference } from "@shared/types";
import type Document from "~/models/Document";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import usePolicy from "~/hooks/usePolicy";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useStores from "~/hooks/useStores";
import {
  newDocumentPath,
  newNestedDocumentPath,
  newNestedTablePath,
  newTablePath,
} from "~/utils/routeHelpers";
import { createInternalLinkAction } from "~/actions";
import { ActiveDocumentSection } from "~/actions/sections";
import { useMenuAction } from "~/hooks/useMenuAction";
import Tooltip from "~/components/Tooltip";
import Button from "~/components/Button";

type Props = {
  document: Document;
};

function NewChildDocumentMenu({ document }: Props) {
  const { t } = useTranslation();
  const canCollection = usePolicy(document.collectionId);
  const team = useCurrentTeam();
  const { collections } = useStores();
  const tableEnabled = !!team.getPreference(TeamPreference.TableBeta);

  const collection = document.collectionId
    ? collections.get(document.collectionId)
    : undefined;
  const collectionName = collection ? collection.name : t("collection");

  const actions = React.useMemo(
    () => {
      const nextActions = [
        createInternalLinkAction({
        name: (
          <Trans
            defaults="New document in <em>{{ collectionName }}</em>"
            values={{
              collectionName,
            }}
            components={{
              em: <strong />,
            }}
          />
        ),
        section: ActiveDocumentSection,
        visible: !!canCollection.createDocument,
        icon: <DocumentIcon />,
        to: newDocumentPath(document.collectionId),
      }),
      ];

      if (tableEnabled) {
        nextActions.push(
          createInternalLinkAction({
            name: (
              <Trans
                defaults="New table in <em>{{ collectionName }}</em>"
                values={{
                  collectionName,
                }}
                components={{
                  em: <strong />,
                }}
              />
            ),
            section: ActiveDocumentSection,
            visible: !!canCollection.createDocument,
            icon: <TableIcon />,
            to: newTablePath(document.collectionId),
          })
        );
      }

      nextActions.push(
        createInternalLinkAction({
        name: (
          <Trans
            defaults="New document in <em>{{ collectionName }}</em>"
            values={{
              collectionName: document.titleWithDefault,
            }}
            components={{
              em: <strong />,
            }}
          />
        ),
        section: ActiveDocumentSection,
        visible: true,
        icon: <DocumentIcon />,
        to: newNestedDocumentPath(document.id),
      })
      );

      if (tableEnabled) {
        nextActions.push(
          createInternalLinkAction({
            name: (
              <Trans
                defaults="New table in <em>{{ collectionName }}</em>"
                values={{
                  collectionName: document.titleWithDefault,
                }}
                components={{
                  em: <strong />,
                }}
              />
            ),
            section: ActiveDocumentSection,
            visible: true,
            icon: <TableIcon />,
            to: newNestedTablePath(document.id),
          })
        );
      }

      return nextActions;
    },
    [
      collectionName,
      canCollection.createDocument,
      document.id,
      document.titleWithDefault,
      document.collectionId,
      tableEnabled,
    ]
  );

  const rootAction = useMenuAction(actions);

  return (
    <Tooltip content={t("New document")} shortcut="n" placement="bottom">
      <DropdownMenu
        action={rootAction}
        align="end"
        ariaLabel={t("New child document")}
      >
        <Button icon={<PlusIcon />} neutral>
          {t("New doc")}
        </Button>
      </DropdownMenu>
    </Tooltip>
  );
}

export default observer(NewChildDocumentMenu);
