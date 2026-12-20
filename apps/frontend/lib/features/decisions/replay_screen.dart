import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api_client.dart';
import '../../core/labels.dart';
import '../../shared/widgets.dart';

/// What has moved since a decision was made, and whether it still holds.
class ReplayScreen extends ConsumerStatefulWidget {
  const ReplayScreen({super.key, required this.id, required this.title});

  final String id;
  final String title;

  @override
  ConsumerState<ReplayScreen> createState() => _ReplayScreenState();
}

class _ReplayScreenState extends ConsumerState<ReplayScreen> {
  final _note = TextEditingController();

  String get _now => '/decisions/${widget.id}/replay';
  String get _past => '/decisions/${widget.id}/replays';

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _record(String verdict) async {
    final note = _note.text.trim();
    if (note.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Say why in the note.')));
      return;
    }
    final api = ref.read(apiProvider);
    var saved = false;
    await attempt(context, () async {
      await api.post(_past, {'verdict': verdict, 'note': note});
      saved = true;
    });
    if (!saved || !mounted) return;
    _note.clear();
    ref.invalidate(getProvider(_past));
  }

  List<Widget> _lines(String title, String none, List<dynamic> lines) => [
    Heading(title),
    if (lines.isEmpty) Text(none),
    for (final line in lines) Text('• $line'),
  ];

  @override
  Widget build(BuildContext context) {
    final past = ref.watch(getProvider(_past)).value as List?;
    return Scaffold(
      appBar: AppBar(title: const Text('Review the decision')),
      body: AsyncView(
        value: ref.watch(getProvider(_now)),
        onRetry: () => ref.invalidate(getProvider(_now)),
        builder: (data) {
          final found = data as Map<String, dynamic>;
          final from = found['baselineVersion'];
          final to = found['currentVersion'];
          return PageBody(
            children: [
              Text(
                widget.title,
                style: Theme.of(context).textTheme.titleMedium,
              ),
              Text(
                from == null || to == null
                    ? 'No published version from the time of the decision to '
                          'compare with.'
                    : 'Comparing version $from, current then, with version $to.',
              ),
              ..._lines(
                'Reasons to look again',
                'Nothing found. That is not proof the decision still holds.',
                found['concerns'] as List,
              ),
              ..._lines('Other changes', 'None.', found['changes'] as List),
              const Heading('Your review'),
              TextField(
                controller: _note,
                maxLength: 4000,
                minLines: 2,
                maxLines: 6,
                decoration: const InputDecoration(labelText: 'Note'),
              ),
              Wrap(
                spacing: 12,
                children: [
                  FilledButton(
                    onPressed: () => _record('HOLDS'),
                    child: const Text('It still holds'),
                  ),
                  OutlinedButton(
                    onPressed: () => _record('REVISIT'),
                    child: const Text('Revisit it'),
                  ),
                ],
              ),
              if (past != null && past.isNotEmpty) ...[
                const Heading('Earlier reviews'),
                for (final review in past.cast<Map<String, dynamic>>())
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(review['note'] as String),
                    subtitle: Text(
                      '${words(review['verdict'])} · '
                      '${(review['createdAt'] as String).substring(0, 10)}',
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }
}
