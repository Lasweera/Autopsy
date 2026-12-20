import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

/// Override with `--dart-define=API_BASE_URL=...`.
const apiBaseUrl = String.fromEnvironment(
  'API_BASE_URL',
  defaultValue: 'http://127.0.0.1:3100/api/v1',
);

final httpClientProvider = Provider<http.Client>((ref) {
  final client = http.Client();
  ref.onDispose(client.close);
  return client;
});

/// Whether the API and its database are ready.
final apiReadyProvider = FutureProvider<bool>((ref) async {
  try {
    final response = await ref
        .watch(httpClientProvider)
        .get(Uri.parse('$apiBaseUrl/health/ready'))
        .timeout(const Duration(seconds: 5));
    return response.statusCode == 200;
  } on Exception {
    return false;
  }
});
