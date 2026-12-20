/**
 * The canonical architecture model (blueprint section 9). Every importer,
 * editor, analysis and report uses these types. No framework imports here.
 */

export const SCHEMA_VERSION = 1;

export const NODE_TYPES = [
  'APPLICATION',
  'FRONTEND',
  'BACKEND',
  'MICROSERVICE',
  'DATABASE',
  'CACHE',
  'MESSAGE_QUEUE',
  'EVENT_BUS',
  'CONTAINER',
  'CLUSTER',
  'SERVER',
  'GATEWAY',
  'LOAD_BALANCER',
  'DNS',
  'FIREWALL',
  'SERVICE_ACCOUNT',
  'IDENTITY_PROVIDER',
  'SECRET_STORE',
  'EXTERNAL_API',
  'PAYMENT_PROVIDER',
  'OTHER',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  'SYNC_DEPENDENCY',
  'ASYNC_DEPENDENCY',
  'DATA_ACCESS',
  'HOSTED_ON',
  'NETWORK_REACHABILITY',
  'AUTHENTICATES_WITH',
  'AUTHORIZED_BY',
  'ROUTES_TO',
  'REPLICATES_TO',
  'SHARES_RESOURCE',
  'TRUSTS',
  'RECOVERS_THROUGH',
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

export const CRITICALITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Criticality = (typeof CRITICALITIES)[number];

export const EDGE_DIRECTIONS = ['DIRECTED', 'BIDIRECTIONAL'] as const;
export type EdgeDirection = (typeof EDGE_DIRECTIONS)[number];

/**
 * How a relationship is known.
 * - DECLARED: a person or a source file states it.
 * - INFERRED: the platform derived it.
 * - OBSERVED: measured in a controlled experiment or from runtime evidence.
 * - VERIFIED: confirmed against evidence by a reviewer.
 * - UNVERIFIED: claimed, with nothing supporting it yet.
 */
export const VERIFICATION_STATUSES = [
  'DECLARED',
  'INFERRED',
  'OBSERVED',
  'VERIFIED',
  'UNVERIFIED',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Statuses a person may set by hand. The others need recorded evidence. */
export const MANUAL_STATUSES = ['DECLARED', 'INFERRED', 'UNVERIFIED'] as const;

export interface Provenance {
  sourceType: 'MANUAL' | 'IMPORT';
  extractedAt: string;
  sourceReference?: string;
  parserVersion?: string;
  sourceLocator?: string;
  notes?: string;
}

/** A number never stands alone: it needs a reason. */
export interface Confidence {
  value: number;
  reason: string;
}

export type Properties = Record<string, string | number | boolean | null>;

export interface ArchitectureNode {
  id: string;
  externalId?: string;
  name: string;
  type: NodeType;
  description?: string;
  criticality: Criticality;
  environment?: string;
  properties: Properties;
  tags: string[];
  provenance: Provenance;
}

export interface ArchitectureEdge {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  type: EdgeType;
  direction: EdgeDirection;
  properties: Properties;
  verificationStatus: VerificationStatus;
  confidence?: Confidence;
  provenance: Provenance;
}

export interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
}
