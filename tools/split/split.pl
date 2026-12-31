#!/usr/bin/perl
# 按 analyze.js 给的 spec 把一个大的 index.tsx 拆成几个文件。
#
#   perl tools/split/split.pl <spec 文件>          只校验，不写
#   perl tools/split/split.pl <spec 文件> write    校验全过才写
#
# 每个文件的内容都要和浏览器里算出来的校验和一致才落盘——spec 是手抄过来的，抄错一个字就会在这里拦下。
# spec 的行：D 目录 / F 文件名 校验和 行数 / R 起:止 起:止 …（原文件的行范围）/ X 要补 export 的行号 / I 一行 import
# 必须在仓库根目录跑，而且原文件要和 analyze.js 读的那个 commit 一致（工作区是干净的）。
use utf8; use strict; use warnings; use Encode ();
binmode STDOUT, ':utf8';
sub rd { my $f = shift; open my $h, '<:raw:encoding(UTF-8)', $f or die "$f $!"; local $/; my $s = <$h>; close $h; $s }
sub wr { my ($f, $s) = @_; open my $h, '>:raw:encoding(UTF-8)', $f or die "$f $!"; print $h $s; close $h }
sub fnv { my $b = Encode::encode('UTF-8', shift); my $h = 0x811c9dc5; for my $c (unpack 'C*', $b) { $h ^= $c; $h = ($h * 16777619) & 0xFFFFFFFF } $h }

my ($spec, $mode) = @ARGV; die "用法见文件开头\n" unless $spec;
my $write = ($mode // '') eq 'write';
open my $fh, '<:encoding(UTF-8)', $spec or die $!;
my (@files, $dir, $cur);
while (<$fh>) {
  s/\r?\n$//;
  if    (/^D (.+)/)               { $dir = $1 }
  elsif (/^F (\S+) (\d+) (\d+)/)  { $cur = { dir => $dir, name => $1, hash => $2, n => $3, r => [], x => {}, i => [] }; push @files, $cur }
  elsif (/^R (.+)/)               { $cur->{r} = [ map { [ split /:/ ] } split / /, $1 ] }
  elsif (/^X (.+)/)               { $cur->{x}{$_} = 1 for split / /, $1 }
  elsif (/^I (.*)/)               { push @{ $cur->{i} }, $1 }
  elsif (/\S/)                    { die "看不懂的 spec 行: $_\n" }
}
my (%src, %crlf, %out, $bad);
for my $f (@files) {
  my $s = $src{ $f->{dir} } //= do {
    my $t = rd("$f->{dir}/index.tsx"); $crlf{ $f->{dir} } = $t =~ /\r\n/ ? 1 : 0; $t =~ s/\r\n/\n/g; [ split /\n/, $t, -1 ];
  };
  my @parts;
  for my $r (@{ $f->{r} }) {
    my ($a, $b) = @$r; my @ls = @$s[ $a - 1 .. $b - 1 ];
    for my $k (0 .. $#ls) { $ls[$k] = "export $ls[$k]" if $f->{x}{ $a + $k } }
    push @parts, join("\n", @ls);
  }
  my $text = join("\n", @{ $f->{i} }) . "\n\n" . join("\n\n", @parts) . "\n";
  my $h = fnv($text); my $n = () = $text =~ /\n/g;
  if ($h != $f->{hash} || $n != $f->{n}) { print "对不上 $f->{dir}/$f->{name}: 校验和 $h（应为 $f->{hash}），行数 $n（应为 $f->{n}）\n"; $bad++ }
  $text =~ s/^\n+//;    # 没有 import 的文件开头不留空行
  $out{"$f->{dir}/$f->{name}"} = [ $text, $crlf{ $f->{dir} } ];
}
die "校验没过，什么都没写\n" if $bad;
print "全部 ", scalar(@files), " 个文件校验一致\n";
if ($write) {
  for my $p (sort keys %out) {
    my ($t, $c) = @{ $out{$p} }; my $n = () = $t =~ /\n/g; $t =~ s/\n/\r\n/g if $c;
    wr($p, $t); printf "写入 %-48s %d 行\n", $p, $n;
  }
}
