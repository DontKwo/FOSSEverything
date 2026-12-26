import React from 'react';
import { ToolPageTemplate, type TemplateTab } from '../templates/ToolPageTemplate';

export type WorkspaceTab = TemplateTab;

interface ToolWorkspaceProps {
  toolId: string;
  tabs?: readonly WorkspaceTab[];
  activeTab?: string;
  onTabChange?: (tabId: string) => void;
  setupExpanded?: boolean;
  onToggleSetup?: () => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

/** Tool workspace shell backed by the shared pywebview-faithful ToolPageTemplate. */
export function ToolWorkspace(props: ToolWorkspaceProps): React.ReactElement {
  return <ToolPageTemplate {...props} />;
}
