const nodeTypes = [
  'APPLICATION', 'FRONTEND', 'BACKEND', 'MICROSERVICE', 'DATABASE', 'CACHE',
  'MESSAGE_QUEUE', 'EVENT_BUS', 'CONTAINER', 'CLUSTER', 'SERVER', 'GATEWAY',
  'LOAD_BALANCER', 'DNS', 'FIREWALL', 'SERVICE_ACCOUNT', 'IDENTITY_PROVIDER',
  'SECRET_STORE', 'EXTERNAL_API', 'PAYMENT_PROVIDER', 'OTHER', //
];

const criticalities = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

/// `MESSAGE_QUEUE` to `Message queue`.
String words(Object? code) {
  final text = '$code'.replaceAll('_', ' ').toLowerCase();
  return text.isEmpty ? text : text[0].toUpperCase() + text.substring(1);
}

String statusLabel(Object? status) =>
    status == 'UNVERIFIED' ? 'Not yet verified' : words(status);
