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
  Future<dynamic> post(
    String path, [
    Object? body,
    Duration wait = _usualWait,
  ]) => _send('POST', path, body ?? const <String, dynamic>{}, wait);
  Future<dynamic> patch(String path, Object body) => _send('PATCH', path, body);
  Future<dynamic> put(String path, Object body) => _send('PUT', path, body);
  Future<dynamic> delete(String path) => _send('DELETE', path);

  /// What a server-sent event stream sends, one object per event. It ends when
  /// the server closes it, and fails if nothing arrives for half a minute.
  Stream<Map<String, dynamic>> events(String path) async* {
    const patience = Duration(seconds: 30);
    final request = http.Request('GET', Uri.parse('$apiBaseUrl$path'));
    request.headers['accept'] = 'text/event-stream';
    if (_token != null) request.headers['authorization'] = 'Bearer $_token';
    final response = await _http.send(request).timeout(patience);
    if (response.statusCode >= 300) {
      throw ApiException(
        'The request failed (${response.statusCode}).',
        status: response.statusCode,
      );
    }
    final lines = response.stream
        .timeout(patience)
        .transform(utf8.decoder)
        .transform(const LineSplitter());
    await for (final line in lines) {
      if (line.startsWith('data:')) {
        yield jsonDecode(line.substring(5)) as Map<String, dynamic>;
      }
    }
  }

  static const _usualWait = Duration(seconds: 30);

  Future<dynamic> _send(
    String method,
    String path, [
    Object? body,
    Duration wait = _usualWait,
  ]) async {
    final request = http.Request(method, Uri.parse('$apiBaseUrl$path'));
    if (_token != null) request.headers['authorization'] = 'Bearer $_token';
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _http.send(request).timeout(wait),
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

/// The lists the API serves a page at a time, and each one's largest page.
final _pageSizes = {
  RegExp(r'^/projects\?limit=100$'): 100,
  RegExp(r'^/projects/[^/]+/versions$'): 100,
  RegExp(r'^/versions/[^/]+/scenarios$'): 100,
  RegExp(r'^/versions/[^/]+/investigations$'): 50,
  RegExp(r'^/investigations/[^/]+/findings\?limit=200$'): 200,
  RegExp(r'/decisions$'): 500,
  RegExp(r'/assumptions$'): 1000,
  RegExp(r'/evidence$'): 1000,
};

/// Enough for any real project, and an end if a server keeps sending.
const _mostPages = 20;

/// Every item of a paged list, so that a screen never shows only some of it.
Future<dynamic> getAll(ApiClient api, String path) async {
  final size = _pageSizes.entries
      .where((e) => e.key.hasMatch(path))
      .firstOrNull
      ?.value;
  final first = await api.get(path);
  if (size == null || first is! List || first.length < size) return first;
  final all = [...first];
  for (var page = 1; page < _mostPages; page++) {
    final next =
        await api.get(
              '$path${path.contains('?') ? '&' : '?'}offset=${page * size}',
            )
            as List<dynamic>;
    all.addAll(next);
    if (next.length < size) break;
  }
  return all;
}

/// A GET whose result a screen shows. Invalidate it to reload.
final getProvider = FutureProvider.autoDispose.family<dynamic, String>(
  (ref, path) => getAll(ref.watch(apiProvider), path),
  retry: (_, _) => null,
);
