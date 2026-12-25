export type Role = 'VIEWER' | 'EDITOR' | 'ADMIN' | 'OWNER';
export type TeamRole = 'MEMBER' | 'ADMIN' | 'OWNER';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

export const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
export const ROLE_ORDER: Role[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];

export const atLeast = (role: Role | undefined, min: Role) =>
  role !== undefined && ROLE_ORDER.indexOf(role) >= ROLE_ORDER.indexOf(min);

export interface User {
  id: string;
  email: string;
  name: string;
  avatarColor: string | null;
  /** Illustrated picture code ("v1:<seed>"); null = initials. */
  avatar?: string | null;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  role: Role;
  memberCount: number;
  collectionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
}

export interface Variable {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  secret?: boolean;
}

export type BodyMode = 'none' | 'json' | 'text' | 'xml' | 'html' | 'urlencoded' | 'form-data' | 'graphql';

export interface RequestBody {
  mode: BodyMode;
  /** The text body; for GraphQL, the query. */
  raw: string;
  fields: KeyValue[];
  /** GraphQL variables as JSON text. */
  variables?: string;
}

export type AuthType = 'inherit' | 'none' | 'bearer' | 'basic' | 'apikey' | 'oauth2';

export type OAuthGrant = 'client_credentials' | 'password';

export interface AuthConfig {
  type: AuthType;
  token?: string;
  /** basic auth, and the OAuth 2.0 password grant */
  username?: string;
  password?: string;
  key?: string;
  value?: string;
  in?: 'header' | 'query';
  // OAuth 2.0 (tokens themselves are kept in this browser only, never saved with the request)
  grantType?: OAuthGrant;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  audience?: string;
  /** How the client id/secret are sent to the token URL. */
  clientAuth?: 'header' | 'body';
}

export interface ResponseExample {
  id: string;
  name: string;
  status: number;
  body: string;
  contentType?: string | null;
  createdAt: string;
}

export interface ApiRequest {
  id: string;
  collectionId: string;
  folderId: string | null;
  name: string;
  method: HttpMethod;
  url: string;
  description: string;
  headers: KeyValue[];
  queryParams: KeyValue[];
  body: RequestBody;
  auth: AuthConfig;
  examples: ResponseExample[];
  /** Response checks and values saved from responses. Never part of public docs. */
  tests: RequestTests;
  sortOrder: number;
  updatedAt: string;
  /** Team workflow marker; null/absent = not marked. Never included in public docs. */
  integrationStatus?: IntegrationStatus | null;
}

// ---------- Response tests & saved values ----------

/** Where a check or a saved value reads from. */
export type TestSource = 'status' | 'time' | 'size' | 'header' | 'body' | 'text';
export type TestOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'notContains' | 'exists' | 'notExists' | 'matches' | 'type';

/** A check on the response, e.g. status eq 200, or body path "user.id" exists. */
export interface Assertion {
  id: string;
  enabled: boolean;
  source: TestSource;
  /** JSON path for body ("data.items[0].id"), header name for header; unused otherwise. */
  path: string;
  op: TestOp;
  /** Expected value; may use {{variables}}. Unused for exists / notExists. */
  value: string;
}

export type CaptureScope = 'environment' | 'collection' | 'global';

/** Saves a value from the response into a variable, e.g. body "token" → {{token}} in the environment. */
export interface Capture {
  id: string;
  enabled: boolean;
  source: Exclude<TestSource, 'time' | 'size' | 'text'>;
  path: string;
  variable: string;
  scope: CaptureScope;
}

export interface RequestTests {
  assertions: Assertion[];
  captures: Capture[];
}

export type IntegrationStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'INTEGRATED';

export type RequestDraft = Pick<
  ApiRequest,
  'name' | 'method' | 'url' | 'description' | 'headers' | 'queryParams' | 'body' | 'auth' | 'tests'
>;

export interface Folder {
  id: string;
  collectionId: string;
  parentId: string | null;
  name: string;
  description: string;
  sortOrder: number;
  updatedAt: string;
}

export interface Collection {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  variables: Variable[];
  auth: AuthConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CollectionSummary {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  requestCount: number;
  updatedAt: string;
}

export interface CollectionDetail {
  collection: Collection;
  folders: Folder[];
  requests: ApiRequest[];
  /** Documents (Markdown pages) in the collection tree. */
  pages: CollectionPage[];
}

/** A document: Markdown text that lives in the collection tree next to requests. */
export interface CollectionPage {
  id: string;
  collectionId: string;
  folderId: string | null;
  name: string;
  content: string;
  sortOrder: number;
  /** For conflict-safe saving: send back the version you started editing. */
  version: number;
  updatedAt: string;
  updatedByName: string | null;
}

export interface Environment {
  id: string;
  workspaceId: string;
  name: string;
  variables: Variable[];
  global: boolean;
  updatedAt: string;
}

export interface Header {
  key: string;
  value: string;
}

export interface ExecuteResponse {
  status: number;
  statusText: string;
  headers: Header[];
  body: string;
  bodyEncoding: 'text' | 'base64';
  contentType: string | null;
  durationMs: number;
  size: number;
  truncated: boolean;
  error: string | null;
  /** Where the request was sent from (set by the client; not part of the server API). */
  via?: 'server' | 'agent' | 'browser';
}

export interface HistoryItem {
  id: string;
  requestId: string | null;
  requestName: string | null;
  method: HttpMethod;
  url: string;
  statusCode: number | null;
  durationMs: number | null;
  responseSize: number | null;
  createdAt: string;
}

export interface ShareLink {
  id: string;
  token: string;
  collectionId: string;
  enabled: boolean;
  active: boolean;
  expiresAt: string | null;
  viewCount: number;
  createdAt: string;
}

export interface Member {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarColor: string | null;
  /** Illustrated picture code ("v1:<seed>"); null = initials. */
  avatar?: string | null;
  role: Role;
  createdAt: string;
}

export interface WorkspaceTeam {
  id: string;
  teamId: string;
  teamName: string;
  memberCount: number;
  role: Role;
  createdAt: string;
}

export interface JoinCode {
  /** Formatted like "K7QM-X2PD"; null when joining by code is disabled. */
  code: string | null;
  role: Role;
  enabled: boolean;
}

export interface MembersResponse {
  members: Member[];
  teams: WorkspaceTeam[];
  /** Only provided to admins. */
  joinCode: JoinCode | null;
}

export interface MergeResult {
  collection: Collection;
  requestsAdded: number;
  requestsUpdated: number;
  /** Matched requests that were already identical. */
  requestsUnchanged: number;
  foldersAdded: number;
  dryRun: boolean;
  /** Restore point taken before the merge (null for a preview or when nothing changed). */
  restorePointId: string | null;
  pagesAdded: number;
  pagesUpdated: number;
}

/** A saved copy of a collection that it can be rolled back to. */
export interface RestorePoint {
  id: string;
  label: string;
  /** Saved by MagiDoc before a merge, organize or restore (vs. by a person). */
  automatic: boolean;
  folderCount: number;
  requestCount: number;
  createdByName: string | null;
  createdAt: string;
}

export interface RestoreResult {
  collectionId: string;
  name: string;
  folderCount: number;
  requestCount: number;
  /** Restore point with the state from just before this restore. */
  backupId: string;
}

export type WsMessageFormat = 'text' | 'json';

export interface WsSavedMessage {
  id: string;
  name: string;
  body: string;
  format: WsMessageFormat;
}

export interface WebSocketConnection {
  id: string;
  workspaceId: string;
  name: string;
  url: string;
  protocols: string[];
  messages: WsSavedMessage[];
  updatedAt: string;
}

export type SnippetKind = 'NOTE' | 'CODE';

export interface Person {
  id: string;
  name: string;
  avatarColor: string | null;
  /** Illustrated picture code ("v1:<seed>"); null = initials. */
  avatar?: string | null;
}

export interface SnippetSummary {
  id: string;
  title: string;
  kind: SnippetKind;
  language: string | null;
  pinned: boolean;
  preview: string;
  createdBy: Person | null;
  updatedBy: Person | null;
  updatedAt: string;
  version: number;
}

export interface Snippet {
  id: string;
  workspaceId: string;
  title: string;
  kind: SnippetKind;
  language: string | null;
  content: string;
  pinned: boolean;
  createdBy: Person | null;
  updatedBy: Person | null;
  createdAt: string;
  updatedAt: string;
  version: number;
  canDelete: boolean;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  myRole: TeamRole;
  memberCount: number;
  createdAt: string;
}

export interface TeamMember {
  id: string;
  userId: string;
  name: string;
  email: string;
  avatarColor: string | null;
  /** Illustrated picture code ("v1:<seed>"); null = initials. */
  avatar?: string | null;
  role: TeamRole;
  createdAt: string;
}

export interface TeamDetail {
  team: Team;
  members: TeamMember[];
  workspaces: { workspaceId: string; workspaceName: string; role: Role }[];
}

export interface Activity {
  id: string;
  userId: string | null;
  userName: string;
  userColor: string | null;
  userAvatar?: string | null;
  action: string;
  targetType: string;
  targetName: string | null;
  createdAt: string;
}

export interface ExportItem {
  type: 'folder' | 'request' | 'page';
  /** Document text (type "page"). */
  content?: string;
  name: string;
  description?: string | null;
  method?: string;
  url?: string;
  headers?: unknown;
  queryParams?: unknown;
  body?: unknown;
  auth?: unknown;
  examples?: unknown;
  items?: ExportItem[];
  integrationStatus?: string | null;
}

export interface ExportCollection {
  magidoc: string;
  name: string;
  description?: string | null;
  variables?: unknown;
  auth?: unknown;
  items: ExportItem[];
}

export interface PublicDocs {
  workspaceName: string;
  detail: CollectionDetail;
}
