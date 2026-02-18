import { NewDocumentIcon, ShapesIcon, TableIcon } from "outline-icons";
import { useEffect, useMemo } from "react";
import Icon from "@shared/components/Icon";
import { DocumentKind, TeamPreference } from "@shared/types";
import { createActionWithChildren, createInternalLinkAction } from "~/actions";
import {
  ActiveCollectionSection,
  DocumentSection,
  TeamSection,
} from "~/actions/sections";
import useStores from "~/hooks/useStores";
import { newDocumentPath, newTablePath } from "~/utils/routeHelpers";

const useTemplatesAction = () => {
  const { documents } = useStores();

  useEffect(() => {
    void documents.fetchAllTemplates();
  }, [documents]);

  const actions = useMemo(
    () =>
      documents.templatesAlphabetical.map((template) =>
        createInternalLinkAction({
          name: template.titleWithDefault,
          analyticsName: "New document",
          section: template.isWorkspaceTemplate
            ? TeamSection
            : ActiveCollectionSection,
          icon: template.icon ? (
            <Icon
              value={template.icon}
              initial={template.initial}
              color={template.color ?? undefined}
            />
          ) : template.kind === DocumentKind.Table ? (
            <TableIcon />
          ) : (
            <NewDocumentIcon />
          ),
          keywords: "create",
          visible: ({ currentTeamId, activeCollectionId, stores }) => {
            if (
              template.kind === DocumentKind.Table &&
              !stores.auth.team?.getPreference(TeamPreference.TableBeta)
            ) {
              return false;
            }

            if (activeCollectionId) {
              return (
                stores.policies.abilities(activeCollectionId).createDocument &&
                (template.collectionId === activeCollectionId ||
                  template.isWorkspaceTemplate)
              );
            }
            return (
              !!currentTeamId &&
              stores.policies.abilities(currentTeamId).createDocument &&
              template.isWorkspaceTemplate
            );
          },
          to: ({ activeCollectionId, sidebarContext }) => {
            const [pathname, search] =
              template.kind === DocumentKind.Table
                ? newTablePath(template.collectionId ?? activeCollectionId, {
                    templateId: template.id,
                  }).split("?")
                : newDocumentPath(template.collectionId ?? activeCollectionId, {
                    templateId: template.id,
                  }).split("?");

            return {
              pathname,
              search,
              state: { sidebarContext },
            };
          },
        })
      ),
    [documents.templatesAlphabetical]
  );

  const newFromTemplate = useMemo(
    () =>
      createActionWithChildren({
        id: "templates",
        name: ({ t }) => t("New from template"),
        placeholder: ({ t }) => t("Choose a template"),
        section: DocumentSection,
        icon: <ShapesIcon />,
        visible: ({ currentTeamId, activeCollectionId, stores }) => {
          if (activeCollectionId) {
            return stores.policies.abilities(activeCollectionId).createDocument;
          }
          return (
            !!currentTeamId &&
            stores.policies.abilities(currentTeamId).createDocument
          );
        },
        children: actions,
      }),
    [actions]
  );

  return newFromTemplate;
};

export default useTemplatesAction;
