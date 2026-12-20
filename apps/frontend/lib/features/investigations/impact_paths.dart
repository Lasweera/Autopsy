import 'package:flutter/material.dart';

import '../../core/labels.dart';

/// Each affected component with the chain that leads to it.
class ImpactPaths extends StatelessWidget {
  const ImpactPaths({super.key, required this.paths, required this.names});

  final List<dynamic> paths;
  final Map<String, String> names;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      if (paths.isEmpty) const Text('No component is modelled as affected.'),
      for (final path in paths)
        ListTile(
          dense: true,
          contentPadding: EdgeInsets.zero,
          leading: Icon(
            path['effect'] == 'UNAVAILABLE'
                ? Icons.block
                : Icons.hourglass_bottom,
          ),
          title: Text(
            '${names[path['nodeId']]}: may be '
            '${words(path['effect']).toLowerCase()}',
          ),
          subtitle: Text(
            '${(path['pathNodeIds'] as List).map((id) => names[id]).join(' → ')}'
            '\nWeakest link: ${statusLabel(path['weakestStatus'])}',
          ),
        ),
    ],
  );
}
