#!/usr/bin/perl
# Short Video Clipper's helper on macOS. Chrome starts it through native messaging; it saves
# YouTube videos with yt-dlp and ffmpeg, which the installer puts in the same folder.
# Messages: info {url} -> formats; save {url, format, ext, name} -> progress ... done | error,
# cancel while saving; reveal {file}.
use strict;
use warnings;
use Cwd qw(abs_path);
use File::Basename qw(dirname);
use File::Path qw(remove_tree);
use File::Temp qw(tempdir);
use IO::Select;
use JSON::PP;
use POSIX qw(setsid);
use Time::HiRes qw(time);

my $VERSION = 1;
my $DIR = dirname(abs_path($0));
# The SVC_ variables are for tests.
my $YTDLP = $ENV{SVC_YTDLP} || "$DIR/yt-dlp";
my $FFMPEG = $ENV{SVC_FFMPEG} || $DIR;
my $DOWNLOADS = $ENV{SVC_DOWNLOADS} || "$ENV{HOME}/Downloads";
my $STAMP = "$DIR/last-update";
my @YTDLP = ($YTDLP, '--no-config', '--no-update', '--no-playlist', '--encoding', 'utf-8', '--ffmpeg-location', $FFMPEG);
my $JSON = JSON::PP->new->utf8->canonical;
my ($child, $temp); # the running yt-dlp and its folder, for the signal handler

binmode STDIN;
binmode STDOUT;
$SIG{PIPE} = 'IGNORE';
$SIG{TERM} = $SIG{INT} = $SIG{HUP} = sub { stop(); exit 1 };

sub send_message {
  my $body = $JSON->encode({version => $VERSION, %{$_[0]}});
  syswrite STDOUT, pack('L', length $body) . $body;
}

sub read_exact {
  my ($size) = @_;
  my $data = '';
  while (length $data < $size) {
    my $got = sysread STDIN, $data, $size - length $data, length $data;
    return undef unless $got;
  }
  return $data;
}

sub read_message {
  my $head = read_exact(4);
  my $body = defined $head ? read_exact(unpack 'L', $head) : undef;
  return defined $body ? eval { $JSON->decode($body) } : undef;
}

# exec wants bytes; strings from JSON are characters.
sub bytes { my $s = shift; utf8::encode($s) if utf8::is_utf8($s); $s }
sub text { my $s = shift; utf8::decode($s); $s }

# Starts a program in its own process group, its output and errors on one pipe.
sub start {
  my @command = map { bytes($_) } @_;
  pipe(my $read, my $write) or die "pipe: $!";
  my $pid = fork // die "fork: $!";
  if (!$pid) {
    close $read;
    setpgrp(0, 0);
    open STDIN, '<', '/dev/null';
    open STDOUT, '>&', $write;
    open STDERR, '>&', $write;
    exec { $command[0] } @command or POSIX::_exit(127);
  }
  close $write;
  return ($pid, $read);
}

sub stop {
  kill 'TERM', -$child if $child;
  waitpid $child, 0 if $child;
  remove_tree($temp) if $temp && -d $temp;
  ($child, $temp) = ();
}

# Runs a program to the end, within a time limit, and returns its exit code and output lines.
sub capture {
  my ($limit, @command) = @_;
  my ($pid, $out) = start(@command);
  my ($output, $select, $until) = ('', IO::Select->new($out), time + $limit);
  while (time < $until) {
    next unless $select->can_read($until - time);
    last unless sysread $out, $output, 65536, length $output;
  }
  kill 'TERM', -$pid;
  waitpid $pid, 0;
  return ($? >> 8, [split /\r?\n/, $output]);
}

sub last_error {
  my @errors = grep { /^ERROR:/ } @{$_[0]};
  return text(@errors ? $errors[-1] : (grep { /\S/ } @{$_[0]})[-1] // 'yt-dlp stopped');
}

# These do not get better with a newer yt-dlp.
sub lasting { $_[0] =~ /private video|video unavailable|confirm your age|members|live event|premiere|not a bot|no space left|unsupported url|is not a valid url/i }

# The yt-dlp the installer put here is updated at most once per $age seconds.
sub due { !$ENV{SVC_YTDLP} && -w $YTDLP && !(-e $STAMP && time - (stat $STAMP)[9] < $_[0]) }

# True if yt-dlp changed.
sub update {
  return 0 unless due($_[0]);
  if (open my $touch, '>', $STAMP) { close $touch } # the time of this attempt
  my (undef, $out) = capture(300, $YTDLP, '-U');
  return scalar grep { /^Updated yt-dlp to/ } @$out;
}

# The daily update runs on its own, after this helper has answered.
sub update_later {
  return unless due(86400);
  my $pid = fork;
  return if !defined $pid || $pid;
  setsid();
  open STDIN, '<', '/dev/null';
  open STDOUT, '>', '/dev/null';
  open STDERR, '>', '/dev/null';
  POSIX::_exit(0) if fork; # detached from Chrome
  update(86400);
  POSIX::_exit(0);
}

sub info {
  my ($url) = @_;
  return {ok => JSON::PP::false, error => 'bad request'} unless $url =~ m{^https?://};
  my ($code, $out) = capture(120, @YTDLP, '--simulate', '-O', '%(.{id,title,duration,live_status})j',
    '-O', '%(formats.:.{format_id,ext,vcodec,acodec,width,height,fps,tbr,filesize,filesize_approx,protocol,audio_channels,language_preference})j', $url);
  my ($meta) = grep { /^\{/ } @$out;
  my ($formats) = grep { /^\[/ } @$out;
  my $result = $code == 0 && $meta && $formats && eval { +{ok => JSON::PP::true, info => $JSON->decode($meta), formats => $JSON->decode($formats)} };
  return $result || {ok => JSON::PP::false, error => last_error($out)};
}

# A file name that is free in the downloads folder, as bytes, escaped for yt-dlp's template.
sub free_name {
  my ($name, $ext) = @_;
  $name = text(bytes($name // ''));
  $name =~ s{[/\\:*?"<>|\x00-\x1f\x7f]}{-}g;
  $name =~ s/^[.\s]+|[.\s]+$//g;
  $name = substr($name, 0, 100) || 'video';
  my $candidate = bytes($name);
  for (my $n = 1; -e "$DOWNLOADS/$candidate.$ext"; $n++) { $candidate = bytes("$name ($n)") }
  $candidate =~ s/%/%%/g;
  return $candidate;
}

# One attempt: yt-dlp downloads into a temporary folder and moves the finished file to Downloads.
sub download {
  my ($request) = @_;
  my $ext = ($request->{ext} // '') =~ /^(mp4|m4a|webm)$/ ? $1 : 'mp4';
  $temp = tempdir('svc-XXXXXX', TMPDIR => 1);
  ($child, my $out) = start(@YTDLP, '--newline', '--no-mtime', '--progress', '--no-simulate', '-f', $request->{format},
    '--merge-output-format', 'mp4', '-P', "home:$DOWNLOADS", '-P', "temp:$temp", '-o', free_name($request->{name}, $ext) . '.%(ext)s',
    '--progress-template', 'download:SVC %(info.format_id)s %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s',
    '--print', 'after_move:SVCFILE %(filepath)s', $request->{url});
  my $select = IO::Select->new($out, \*STDIN);
  my ($buffer, $file, $cancelled, $sent, @lines) = ('', '', 0, 0);
  READ: while (1) {
    for my $handle ($select->can_read) {
      if (fileno $handle == fileno STDIN) {
        my $message = read_message();
        next if $message && ($message->{cmd} // '') ne 'cancel';
        $cancelled = 1; # cancel, or Chrome closed the port
        last READ;
      }
      last READ unless sysread $out, $buffer, 65536, length $buffer;
      while ($buffer =~ s/^([^\n]*)\n//) {
        my $line = $1 =~ s/\r$//r;
        if (my ($format, $done, $total) = $line =~ /^SVC (\S+) (\d+) (\S+)/) {
          $total = $total =~ /^\d+$/ ? $total + 0 : 0;
          next if time - $sent < 0.3 && $done < $total;
          $sent = time;
          send_message({type => 'progress', format => text($format), downloaded => $done + 0, total => $total});
        } elsif ($line =~ /^SVCFILE (.+)/) {
          $file = text($1);
        } else {
          push @lines, $line;
        }
      }
    }
  }
  if ($cancelled) { stop(); return {type => 'error', code => 'cancelled', error => ''} }
  waitpid $child, 0;
  my $code = $? >> 8;
  $child = undef;
  stop();
  return $code == 0 && $file ? {type => 'done', file => $file} : {type => 'error', error => last_error(\@lines)};
}

sub save {
  my ($request) = @_;
  return {type => 'error', error => 'bad request'}
    unless ($request->{url} // '') =~ m{^https?://} && ($request->{format} // '') =~ m{^\w[\w.+\-/\[\]<=>^*:,]*$};
  my $result = download($request);
  if ($result->{type} eq 'error' && !$result->{code} && !lasting($result->{error}) && due(600)) {
    send_message({type => 'stage', stage => 'update'});
    $result = download($request) if update(600);
  }
  return $result;
}

sub reveal {
  my $file = bytes($_[0] // '');
  return {ok => JSON::PP::false, error => 'file not found'} unless length $file && -e $file;
  capture(10, 'open', '-R', $file) unless $ENV{SVC_NO_REVEAL};
  return {ok => JSON::PP::true};
}

my $request = read_message() or exit 0;
my $cmd = $request->{cmd} // '';
if ($cmd eq 'info') {
  my $result = info($request->{url} // '');
  $result = info($request->{url}) if !$result->{ok} && !lasting($result->{error}) && update(600);
  send_message($result);
  update_later() if $result->{ok};
} elsif ($cmd eq 'save') {
  send_message(save($request));
} elsif ($cmd eq 'reveal') {
  send_message(reveal($request->{file}));
} else {
  send_message({ok => JSON::PP::false, error => "unknown command: $cmd"});
}
