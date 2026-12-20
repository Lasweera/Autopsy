import 'dart:convert';

import 'package:architecture_autopsy/core/api_client.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  ApiClient serving(int total, List<String> asked) => ApiClient(
    MockClient((request) async {
      asked.add(request.url.query);
      final from = int.parse(request.url.queryParameters['offset'] ?? '0');
      final size = (total - from).clamp(0, 50);
      return http.Response(
        jsonEncode(List.generate(size, (i) => from + i)),
        200,
      );
    }),
    null,
    () {},
  );

  test('reads a paged list to its end', () async {
    final asked = <String>[];
    final all = await getAll(serving(120, asked), '/versions/v/investigations');
    expect(all, hasLength(120));
    expect(asked, ['', 'offset=50', 'offset=100']);
  });

  test('asks once for a short list, or one it does not page', () async {
    final asked = <String>[];
    await getAll(serving(3, asked), '/versions/v/investigations');
    await getAll(serving(500, asked), '/workspaces');
    expect(asked, ['', '']);
  });
}
