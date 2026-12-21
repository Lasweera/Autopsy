import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../shared/widgets.dart';

/// Availability worked out from the figures components declare.
class AvailabilityScreen extends ConsumerWidget {
  const AvailabilityScreen({super.key, required this.versionId});

  final String versionId;

  String _percent(num share) {
    final text = (share * 100).toStringAsFixed(3);
    return '${text.replaceFirst(RegExp(r'\.?0+$'), '')}%';
  }

  String _downtime(num minutes) => minutes < 1
      ? 'under a minute'
      : minutes < 120
      ? 'about ${minutes.round()} minutes'
      : 'about ${(minutes / 60).toStringAsFixed(1)} hours';

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final data = getProvider('/versions/$versionId/availability');
    return Scaffold(
      appBar: AppBar(title: const Text('Availability estimate')),
      body: AsyncView(
        value: ref.watch(data),
        onRetry: () => ref.invalidate(data),
        builder: (results) {
          final list = (results as List).cast<Map<String, dynamic>>();
          return PageBody(
            children: [
              const Text(
                'A calculation, not a measurement. A component counts as '
                'available when it and everything it needs through '
                'synchronous links is, using the "availability" each one '
                'declares (such as 99.9). Each is counted once, replicas are '
                'assumed to fail independently, and a component that declares '
                'nothing counts as perfect, which makes the figure an upper '
                'bound.',
              ),
              const SizedBox(height: 12),
              if (list.isEmpty)
                const Text(
                  'No component declares an availability yet. Add an '
                  '"availability" property, such as 99.9, to some.',
                ),
              for (final r in list)
                Card(
                  child: ListTile(
                    title: Text(
                      '${r['name']}: ${r['bound'] == 'UPPER_BOUND' ? 'at most ' : ''}'
                      '${_percent(r['availability'] as num)}',
                    ),
                    subtitle: Text(
                      'Down ${_downtime(r['downtimeMinutesPerMonth'] as num)} '
                      'a month at this figure.'
                      '${(r['undeclared'] as List).isEmpty ? '' : '\nNo figure for: ${(r['undeclared'] as List).join(', ')}'}',
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
