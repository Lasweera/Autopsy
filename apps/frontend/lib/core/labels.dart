const nodeTypes = [
  'APPLICATION', 'FRONTEND', 'BACKEND', 'MICROSERVICE', 'DATABASE', 'CACHE',
  'MESSAGE_QUEUE', 'EVENT_BUS', 'CONTAINER', 'CLUSTER', 'SERVER', 'GATEWAY',
  'LOAD_BALANCER', 'DNS', 'FIREWALL', 'SERVICE_ACCOUNT', 'IDENTITY_PROVIDER',
  'SECRET_STORE', 'EXTERNAL_API', 'PAYMENT_PROVIDER', 'OTHER', //
];

/// The palette's grouping of [nodeTypes].
const nodeTypeGroups = {
  'Application': ['APPLICATION', 'FRONTEND', 'BACKEND', 'MICROSERVICE'],
  'Data': ['DATABASE', 'CACHE', 'MESSAGE_QUEUE', 'EVENT_BUS'],
  'Compute': ['CONTAINER', 'CLUSTER', 'SERVER'],
  'Network': ['GATEWAY', 'LOAD_BALANCER', 'DNS', 'FIREWALL'],
  'Identity': ['SERVICE_ACCOUNT', 'IDENTITY_PROVIDER', 'SECRET_STORE'],
  'External': ['EXTERNAL_API', 'PAYMENT_PROVIDER'],
  'Other': ['OTHER'],
};

const edgeTypes = [
  'SYNC_DEPENDENCY', 'ASYNC_DEPENDENCY', 'DATA_ACCESS', 'HOSTED_ON',
  'NETWORK_REACHABILITY', 'AUTHENTICATES_WITH', 'AUTHORIZED_BY', 'ROUTES_TO',
  'REPLICATES_TO', 'SHARES_RESOURCE', 'TRUSTS', 'RECOVERS_THROUGH', //
];

const criticalities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/// `MESSAGE_QUEUE` to `Message queue`.
String words(Object? code) {
  final text = '$code'.replaceAll('_', ' ').toLowerCase();
  return text.isEmpty ? text : text[0].toUpperCase() + text.substring(1);
}

String statusLabel(Object? status) =>
    status == 'UNVERIFIED' ? 'Not yet verified' : words(status);
