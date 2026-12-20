import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;

import 'api_status.dart';

/// A refusal from the API, or a failure to reach it, in words for the user.
class ApiException implements Exception {
  const ApiException(this.message, {this.status, this.code, this.details});

  final String message;
  final int? status;
  final String? code;
  final Map<String, dynamic>? details;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient(this._http, this._token, this._onExpired);

  final http.Client _http;
  final String? _token;
  final void Function() _onExpired;

  Future<dynamic> get(String path) => _send('GET', path);
  Future<dynamic> post(String path, [Object? body]) =>
      _send('POST', path, body ?? const <String, dynamic>{});
  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body);
  Future<dynamic> put(String path, Object body) => _send('PUT', path, body);
  Future<dynamic> delete(String path) => _send('DELETE', path);

  Future<dynamic> _send(String method, String path, [Object? body]) async {
    final request = http.Request(method, Uri.parse('$apiBaseUrl$path'));
    if (_token != null) request.headers['authorization'] = 'Bearer $_token';
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _http.send(request).timeout(const Duration(seconds: 30)),
      );
    } on Exception {
      throw const ApiException('The API cannot be reached.');
    }
    final json = response.body.isEmpty ? null : _decode(response.body);
    if (response.statusCode < 300) return json;

    if (response.statusCode == 401 && _token != null) _onExpired();
    final error = json is Map<String, dynamic> ? json : null;
    final message = error?['message'];
    throw ApiException(
      switch (message) {
        final String text => text,
        final List<dynamic> list => list.join('\n'),
        _ => 'The request failed (${response.statusCode}).',
      },
      status: response.statusCode,
      code: error?['code'] as String?,
      details: error,
    );
  }

  static dynamic _decode(String body) {
    try {
      return jsonDecode(body);
    } on FormatException {
      return null;
    }
  }
}

/// The session token is held in memory only, so reloading signs you out.
class Session extends Notifier<String?> {
  @override
  String? build() => null;

  void start(String token) => state = token;
  void end() => state = null;
}

final sessionProvider = NotifierProvider<Session, String?>(Session.new);

final apiProvider = Provider<ApiClient>(
  (ref) => ApiClient(
    ref.watch(httpClientProvider),
    ref.watch(sessionProvider),
    () => ref.read(sessionProvider.notifier).end(),
  ),
);

/// A GET whose result a screen shows. Invalidate it to reload.
final getProvider = FutureProvider.autoDispose.family<dynamic, String>(
  (ref, path) => ref.watch(apiProvider).get(path),
  retry: (_, _) => null,
);
