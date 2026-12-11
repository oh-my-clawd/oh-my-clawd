import type { EngineInterface } from 'claude-code'

/** Engine errors may carry the filesystem code either as a field or in the message. A test engine with no fs answer says 
o implementation for fs.read: the same as a file that is not there. */
export function missingStoreFile(error: unknown): boolean {
  const fault = error as { code?: string; message?: string } | null
  if (fault?.code !== undefined) return fault.code === 'ENOENT'
  return /(?:^|:\s*)(?:ENOENT\b|no such file or directory\b|file not found\b|no implementation for fs\.)/i.test(String(fault?.message ?? error))
}

export async function optionalText($: EngineInterface, file: string): Promise<string | undefined> {
  try {
    return String(await $.fs.read(file))
  } catch (error) {
    if (missingStoreFile(error)) return undefined
    throw error
  }
}

export async function linesForAppend($: EngineInterface, file: string): Promise<string[]> {
  return (await optionalText($, file))?.split('\n').filter(line => line.trim() !== '') ?? []
}

// This one short-lived host process owns the lock, the fresh scan and the durable
// reservation. A failed subsequent append may leave a gap; its number stays reserved.
// shortcut: both scans skip lines without '"added"' before parsing, so cost still grows with every line of every log;
// seed from the 'ticket-ids' high-water mark and scan the logs once if Adds near the 15 s limit (T494).
const reserveWindows = `
$ErrorActionPreference = 'Stop'
$dir = $env:OMC_TICKET_DIR
[IO.Directory]::CreateDirectory($dir) | Out-Null
$path = [IO.Path]::Combine($dir, 'ticket-id.lock')
$deadline = [DateTime]::UtcNow.AddSeconds(10)
while ($null -eq $lock) {
  try {
    $lock = [IO.FileStream]::new($path, 'CreateNew', 'ReadWrite', 'None', 4096, 'DeleteOnClose')
  } catch [IO.IOException] {
    # Open only an abandoned lock: a live owner denies all sharing.
    try { $lock = [IO.FileStream]::new($path, 'Open', 'ReadWrite', 'None', 4096, 'DeleteOnClose') }
    catch [IO.IOException] {
      if ([DateTime]::UtcNow -ge $deadline) { throw }
      Start-Sleep -Milliseconds 25
    }
  }
}
try {
  $most = 0L
  foreach ($file in [IO.Directory]::GetFiles($dir, '*.jsonl')) {
    foreach ($line in [IO.File]::ReadLines($file)) {
      if (-not $line.Contains('"added"')) { continue }
      try { $row = ConvertFrom-Json -InputObject $line -ErrorAction Stop } catch { continue }
      if ($row.kind -ceq 'added' -and $row.id -cmatch '^T([0-9]+)$') {
        $most = [Math]::Max($most, [long]$Matches[1])
      }
    }
  }
  $seq = [IO.Path]::Combine($dir, 'ticket-ids')
  $stream = [IO.File]::Open($seq, 'OpenOrCreate', 'ReadWrite', 'None')
  try {
    $reader = [IO.StreamReader]::new($stream)
    while ($null -ne ($line = $reader.ReadLine())) {
      if ($line -ne '') { $most = [Math]::Max($most, [long]$line) }
    }
    $next = $most + 1
    $bytes = [Text.Encoding]::ASCII.GetBytes([char]10 + [string]$next + [char]10)
    $stream.Write($bytes, 0, $bytes.Length)
    $stream.Flush($true)
    Write-Output "T$next"
  } finally { $stream.Dispose() }
} finally { $lock.Dispose() }
`

// The directory flock is released on process exit. Only its holder may reclaim
// a stale exclusive-create file, so two recovering chats cannot steal a live lock.
const reservePosix = `
use strict;
use warnings;
use Fcntl qw(:DEFAULT :flock);
use File::Path qw(make_path);
use JSON::PP;
use IO::Handle;
my $dir = $ENV{OMC_TICKET_DIR};
make_path($dir);
sysopen(my $guard, $dir, O_RDONLY) or die $!;
flock($guard, LOCK_EX) or die $!;
my $path = "$dir/ticket-id.lock";
if (-e $path) { unlink($path) or die $!; }
sysopen(my $lock, $path, O_CREAT | O_EXCL | O_WRONLY, 0600) or die $!;
opendir(my $entries, $dir) or die $!;
my $most = 0;
for my $name (readdir($entries)) {
  next unless $name =~ /\\.jsonl\\z/ && !-d "$dir/$name";
  open(my $file, '<', "$dir/$name") or die $!;
  while (my $line = <$file>) {
    next if index($line, '"added"') < 0;
    my $row = eval { decode_json($line) };
    next unless ref($row) eq 'HASH' && ($row->{kind} // '') eq 'added';
    $most = $1 if ($row->{id} // '') =~ /^T([0-9]+)\\z/ && $1 > $most;
  }
  $file->error and die $!;
  close($file) or die $!;
}
open(my $seq, '+>>', "$dir/ticket-ids") or die $!;
seek($seq, 0, 0) or die $!;
while (<$seq>) { chomp; next if $_ eq ''; die if /\\D/; $most = $_ if $_ > $most; }
$seq->error and die $!;
my $next = $most + 1;
print {$seq} "\\n$next\\n" or die $!;
$seq->flush or die $!;
$seq->sync or die $!;
close($seq) or die $!;
unlink($path) or die $!;
print "T$next\\n";
`

export async function reserveTicketId($: EngineInterface, dir: string): Promise<string | undefined> {
  const argv = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(dir)
    ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', reserveWindows]
    : ['perl', '-e', reservePosix]
  const result = await $.process.run(argv, { env: { OMC_TICKET_DIR: dir }, timeoutMs: 15000 })
  const id = result.stdout.trim()
  if (result.exitCode === 0 && /^T[1-9][0-9]*$/.test(id)) return id
}
