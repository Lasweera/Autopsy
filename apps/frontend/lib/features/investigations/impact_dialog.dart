import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';
import 'impact_paths.dart';

/// Failure impact path for one component of a published version.
Future<void> showImpact(
  BuildContext context,
  String versionPath,
  Map<String, dynamic> node,
) => showDialog<void>(
  context: context,
  builder: (context) => AlertDialog(
    title: Text('If ${node['name']} fails'),
    content: SizedBox(
      width: 560,
      height: 360,
      child: Consumer(
        builder: (context, ref, _) {
          final impact = getProvider(
            '$versionPath/impact?nodeId=${node['id']}',
          );
          final graph = getProvider('$versionPath/graph');
          return AsyncView(
            value: ref.watch(impact),
            onRetry: () => ref.invalidate(impact),
            builder: (data) {
              final nodes = ref.watch(graph).value?['nodes'] as List? ?? [];
              return ListView(
                children: [
                  const Text('Modelled result, not a live test.'),
                  ImpactPaths(
                    paths: data['impacted'] as List,
                    names: {
                      for (final n in nodes)
                        n['id'] as String: n['name'] as String,
                    },
                  ),
                ],
              );
            },
          );
        },
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.pop(context),
        child: const Text('Close'),
      ),
    ],
  ),
);
