import type { Location } from "history";
import { observer } from "mobx-react";
import { DocumentIcon, PlusIcon, TableIcon } from "outline-icons";
import * as React from "react";
import { useTranslation } from "react-i18next";
import { mergeRefs } from "react-merge-refs";
import { useHistory } from "react-router-dom";
import { DocumentKind, TeamPreference, UserPreference } from "@shared/types";
import { ProsemirrorHelper } from "@shared/utils/ProsemirrorHelper";
import { CollectionValidation, DocumentValidation } from "@shared/validations";
import type Collection from "~/models/Collection";
import type Document from "~/models/Document";
import type { RefHandle } from "~/components/EditableTitle";
import { DropdownMenu } from "~/components/Menu/DropdownMenu";
import EditableTitle from "~/components/EditableTitle";
import Fade from "~/components/Fade";
import CollectionIcon from "~/components/Icons/CollectionIcon";
import NudeButton from "~/components/NudeButton";
import { createAction } from "~/actions";
import { DocumentSection } from "~/actions/sections";
import useBoolean from "~/hooks/useBoolean";
import useCurrentTeam from "~/hooks/useCurrentTeam";
import useCurrentUser from "~/hooks/useCurrentUser";
import { useMenuAction } from "~/hooks/useMenuAction";
import usePolicy from "~/hooks/usePolicy";
import useStores from "~/hooks/useStores";
import CollectionMenu from "~/menus/CollectionMenu";
import { documentEditPath } from "~/utils/routeHelpers";
import { useDropToChangeCollection } from "../hooks/useDragAndDrop";
import DropToImport from "./DropToImport";
import Relative from "./Relative";
import type { SidebarContextType } from "./SidebarContext";
import { useSidebarContext } from "./SidebarContext";
import SidebarLink from "./SidebarLink";
import { useCollectionMenuAction } from "~/hooks/useCollectionMenuAction";
import { ActionContextProvider } from "~/hooks/useActionContext";
import CollectionLinkChildren from "./CollectionLinkChildren";
import type { Action } from "~/types";

type Props = {
  collection: Collection;
  expanded?: boolean;
  onDisclosureClick: (ev?: React.MouseEvent<HTMLElement>) => void;
  activeDocument: Document | undefined;
  isDraggingAnyCollection?: boolean;
  depth?: number;
  onClick?: () => void;
};

const CollectionLink: React.FC<Props> = ({
  collection,
  expanded,
  onDisclosureClick,
  isDraggingAnyCollection,
  depth,
  onClick,
}: Props) => {
  const [menuOpen, handleMenuOpen, handleMenuClose] = useBoolean();
  const [isEditing, setIsEditing] = React.useState(false);
  const { documents } = useStores();
  const history = useHistory();
  const can = usePolicy(collection);
  const { t } = useTranslation();
  const sidebarContext = useSidebarContext();
  const user = useCurrentUser();
  const team = useCurrentTeam();
  const tableEnabled = !!team.getPreference(TeamPreference.TableBeta);
  const editableTitleRef = React.useRef<RefHandle>(null);

  const handleTitleChange = React.useCallback(
    async (name: string) => {
      await collection.save({
        name,
      });
    },
    [collection]
  );

  const handleExpand = React.useCallback(() => {
    if (!expanded) {
      onDisclosureClick();
    }
  }, [expanded, onDisclosureClick]);

  const parentRef = React.useRef<HTMLDivElement>(null);
  const [{ isOver, canDrop }, dropRef] = useDropToChangeCollection(
    collection,
    handleExpand,
    parentRef
  );

  const handlePrefetch = React.useCallback(() => {
    void collection.fetchDocuments();
  }, [collection]);

  const handleRename = React.useCallback(() => {
    editableTitleRef.current?.setIsEditing(true);
  }, [editableTitleRef]);

  const newChildTitleRef = React.useRef<RefHandle>(null);
  const [isAddingNewChild, setIsAddingNewChild, closeAddingNewChild] =
    useBoolean();
  const [newChildKind, setNewChildKind] = React.useState(DocumentKind.Doc);

  const handleNewDoc = React.useCallback(
    async (input: string) => {
      try {
        newChildTitleRef.current?.setIsEditing(false);
        const newDocument = await documents.create(
          {
            collectionId: collection.id,
            title: input,
            kind: newChildKind,
            fullWidth: user.getPreference(UserPreference.FullWidthDocuments),
            data: ProsemirrorHelper.getEmptyDocument(),
          },
          { publish: true }
        );
        collection?.addDocument(newDocument);

        closeAddingNewChild();
        history.push({
          pathname: documentEditPath(newDocument),
          state: { sidebarContext },
        });
      } catch (_err) {
        newChildTitleRef.current?.setIsEditing(true);
      }
    },
    [
      user,
      sidebarContext,
      closeAddingNewChild,
      history,
      collection,
      documents,
      newChildKind,
    ]
  );

  const handleAddChild = React.useCallback(
    (kind: DocumentKind) => {
      setNewChildKind(kind);
      setIsAddingNewChild();
      handleExpand();
    },
    [handleExpand, setIsAddingNewChild]
  );

  const newChildActions = React.useMemo(
    (): Action[] =>
      [
        createAction({
          name: t("New document"),
          section: DocumentSection,
          icon: <DocumentIcon />,
          perform: () => {
            handleAddChild(DocumentKind.Doc);
          },
        }),
        tableEnabled
          ? createAction({
              name: t("New table"),
              section: DocumentSection,
              icon: <TableIcon />,
              perform: () => {
                handleAddChild(DocumentKind.Table);
              },
            })
          : undefined,
      ].filter((action): action is Action => !!action),
    [handleAddChild, t, tableEnabled]
  );
  const newChildMenuAction = useMenuAction(newChildActions);

  const contextMenuAction = useCollectionMenuAction({
    collectionId: collection.id,
  });

  return (
    <ActionContextProvider value={{ activeCollectionId: collection.id }}>
      <Relative ref={mergeRefs([parentRef, dropRef])}>
        <DropToImport collectionId={collection.id}>
          <SidebarLink
            onClick={onClick}
            to={{
              pathname: collection.path,
              state: { sidebarContext },
            }}
            expanded={expanded}
            onDisclosureClick={onDisclosureClick}
            onClickIntent={handlePrefetch}
            contextAction={contextMenuAction}
            icon={
              <CollectionIcon collection={collection} expanded={expanded} />
            }
            showActions={menuOpen}
            isActiveDrop={isOver && canDrop}
            isActive={(
              match,
              location: Location<{ sidebarContext?: SidebarContextType }>
            ) => !!match && location.state?.sidebarContext === sidebarContext}
            label={
              <EditableTitle
                title={collection.name}
                onSubmit={handleTitleChange}
                onEditing={setIsEditing}
                canUpdate={can.update}
                maxLength={CollectionValidation.maxNameLength}
                ref={editableTitleRef}
              />
            }
            ellipsis={!isEditing}
            exact={false}
            depth={depth ? depth : 0}
            menu={
              !isEditing &&
              !isDraggingAnyCollection && (
                <Fade>
                  {can.createDocument && (
                    <DropdownMenu
                      action={newChildMenuAction}
                      align="start"
                      ariaLabel={t("New")}
                    >
                      <NudeButton
                        tooltip={{ content: t("New doc"), delay: 500 }}
                        aria-label={t("New nested document")}
                        onClick={(ev) => {
                          ev.preventDefault();
                        }}
                      >
                        <PlusIcon />
                      </NudeButton>
                    </DropdownMenu>
                  )}
                  <CollectionMenu
                    collection={collection}
                    onRename={handleRename}
                    onOpen={handleMenuOpen}
                    onClose={handleMenuClose}
                  />
                </Fade>
              )
            }
          />
        </DropToImport>
      </Relative>
      <CollectionLinkChildren
        collection={collection}
        expanded={!!expanded}
        prefetchDocument={documents.prefetchDocument}
      >
        {isAddingNewChild ? (
          <SidebarLink
            depth={2}
            isActive={() => true}
            ellipsis={false}
            label={
              <EditableTitle
                title=""
                canUpdate
                isEditing
                placeholder={`${newChildKind === DocumentKind.Table ? t("New table") : t("New doc")}…`}
                onCancel={() => {
                  closeAddingNewChild();
                  setNewChildKind(DocumentKind.Doc);
                }}
                onSubmit={handleNewDoc}
                maxLength={DocumentValidation.maxTitleLength}
                ref={newChildTitleRef}
              />
            }
          />
        ) : undefined}
      </CollectionLinkChildren>
    </ActionContextProvider>
  );
};

export default observer(CollectionLink);
