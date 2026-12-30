#!/usr/bin/perl
# 按「原文 → 新文」成对替换，不用在命令行里转义任何字符。
#   perl tools/apply-patch.pl <补丁文件>
# 补丁文件：`@@@ 文件路径` 起一段；每处改动写成
#   <<<
#   原文（必须在文件里恰好出现一次）
#   ===
#   新文
#   >>>
# 全部核对通过才动笔：任何一处原文找不到或出现多次，一个文件都不写。保留原文件的换行风格。
use utf8; use strict; use warnings; binmode STDOUT, ':utf8';
sub rd { my $f = shift; open my $h, '<:raw:encoding(UTF-8)', $f or die "$f $!"; local $/; my $s = <$h>; close $h; $s }
sub wr { my ($f, $s) = @_; open my $h, '>:raw:encoding(UTF-8)', $f or die "$f $!"; print $h $s; close $h }
my $p = rd(shift // die "用法见文件开头\n"); $p =~ s/\r\n/\n/g;
my (%edits, @order, $file, $mode, @old, @new);
for my $l (split /\n/, $p, -1) {
  if (!$mode && $l =~ /^@@@ (.+)/) { $file = $1; push @order, $file unless $edits{$file}; $edits{$file} //= []; next }
  if (!$mode && $l eq '<<<') { $mode = 'old'; @old = @new = (); next }
  if ($mode && $mode eq 'old' && $l eq '===') { $mode = 'new'; next }
  if ($mode && $mode eq 'new' && $l eq '>>>') { push @{ $edits{$file} }, [ join("\n", @old), join("\n", @new) ]; $mode = undef; next }
  if ($mode) { push @{ $mode eq 'old' ? \@old : \@new }, $l; next }
  die "补丁里有看不懂的行: $l\n" if $l =~ /\S/;
}
die "补丁没写完（少了 >>>）\n" if $mode;
my (%out, $bad);
for my $f (@order) {
  my $s = rd($f); my $crlf = $s =~ /\r\n/; $s =~ s/\r\n/\n/g;
  for my $e (@{ $edits{$f} }) {
    my ($o, $n) = @$e; my $c = () = $s =~ /\Q$o\E/g;
    if ($c != 1) { print "✗ $f：出现 $c 次：", substr($o, 0, 70) =~ s/\n/⏎/gr, "\n"; $bad++; next }
    substr($s, index($s, $o), length $o) = $n;
  }
  $s =~ s/\n/\r\n/g if $crlf; $out{$f} = $s;
}
die "有对不上的，什么都没写\n" if $bad;
for my $f (@order) { wr($f, $out{$f}); print "✓ $f（", scalar(@{ $edits{$f} }), " 处）\n" }
