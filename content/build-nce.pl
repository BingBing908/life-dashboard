#!/usr/bin/perl
# 新概念第一册的课组：content/nce-1*.txt → JSON。用法：perl content/build-nce.pl > 输出.json
# 输出没有时间戳；写云端时再补 created_at/updated_at，见私有笔记的 喂养详情.md。
# 格式：`=== 课号 | 奇数课标题 | 偶数课标题 | 这一组学什么`，下面 @talk 讲解、@words（英文 | 音标 | 中文）、
#       @qs（`[题型] 题目` 起一题；`= 对的答案` 可多条；`~ 常见错 :: 提示` 可多条）。
use utf8; use strict; use warnings; use JSON::PP; use Encode ();
binmode STDOUT, ':raw'; binmode STDERR, ':utf8';
my $J = JSON::PP->new->utf8->canonical; my (@out, %seen);
my $trim = sub { my $s = shift // ''; $s =~ s/^\s+|\s+$//g; $s };
for my $f (sort glob('content/nce-1*.txt')) {
  open my $h, '<:encoding(UTF-8)', $f or die "$f: $!"; local $/; my $t = <$h>; $t =~ s/\r\n/\n/g;
  for my $b (split /^=== /m, $t) {
    next unless $b =~ /\S/;
    my ($head, $rest) = split /\n/, $b, 2;
    my ($no, $t1, $t2, $focus) = map { $trim->($_) } split /\|/, $head;
    die "bad head: $head" if !$focus || $seen{$no}++ || $no % 2 == 0;
    my (%s, $k);
    for my $l (split /\n/, $rest) { if ($l =~ /^\@(talk|words|qs)$/) { $k = $1; $s{$k} = '' } else { $s{$k} .= "$l\n" } }
    my @words;
    for (grep { /\S/ } split /\n/, $s{words}) {
      my ($en, $ipa, $cn) = map { $trim->($_) } split /\|/;
      die "$no 单词: $_" unless $cn && $en =~ m{^[A-Za-z .'-]+$} && $ipa =~ m{^/.+/$};
      push @words, { en => $en, cn => "$cn $ipa" };
    }
    my @qs;
    for (grep { /\S/ } split /\n/, $s{qs}) {
      if (/^\[(填空|改写|回答|翻译)\] (.+)$/) { push @qs, { t => $1, q => $trim->($2), a => [], no => [] } }
      elsif (/^= (.+)$/) { push @{ $qs[-1]{a} }, $trim->($1) }
      elsif (/^~ (.+?) :: (.+)$/) { push @{ $qs[-1]{no} }, [ $trim->($1), $trim->($2) ] }
      else { die "$no 题目: $_" }
    }
    for (@qs) { die "$no 没答案: $_->{q}" unless @{ $_->{a} }; die "$no 填空没有空: $_->{q}" if $_->{t} eq '填空' && $_->{q} !~ /___/; delete $_->{no} unless @{ $_->{no} } }
    $s{talk} =~ s/^\s+|\s+$//g;
    push @out, { id => "nce1-$no", board => 'english', kind => '新概念课', title => $t1, body => $s{talk}, sort_order => $no + 0,
      meta => { nce => { n => $no + 0, even => $t2, focus => $focus }, words => \@words, qs => \@qs } };
  }
}
print $J->encode(\@out);
printf STDERR "%d 组，%d 词，%d 题\n", scalar(@out), eval { my $n = 0; $n += @{ $_->{meta}{words} } for @out; $n }, eval { my $n = 0; $n += @{ $_->{meta}{qs} } for @out; $n };
