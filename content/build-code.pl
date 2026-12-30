#!/usr/bin/perl
# 代码题：content/code-lessons-*.txt → JSON。用法：perl content/build-code.pl > 输出.json
# 输出是题目本身（没有时间戳）；写云端时再补 created_at/updated_at，见 docs/喂养详情.md。
# 格式：`=== 编号 | 阶段 | 标题`，下面分节 @lesson @task @starter @stdin @hints(一行一条) @solution @tests(一行一个 JSON，可带自己的 files)，@file 文件名（可多个，程序运行时放在旁边）。
use utf8; use strict; use warnings; use JSON::PP; use Encode ();
binmode STDOUT, ':raw';
my $J = JSON::PP->new->utf8->canonical; my @out; my %seen;
for my $f (sort glob('content/code-lessons-*.txt')) {
  open my $h, '<:encoding(UTF-8)', $f or die "$f: $!"; local $/; my $t = <$h>; $t =~ s/\r\n/\n/g;
  for my $b (split /^=== /m, $t) {
    next unless $b =~ /\S/;
    my ($head, $rest) = split /\n/, $b, 2;
    my ($no, $stage, $title) = map { s/^\s+|\s+$//gr } split /\|/, $head;
    die "bad head: $head" unless defined $title && !$seen{$no}++;
    my (%s, %files); my $k;
    for my $l (split /\n/, $rest) { if ($l =~ /^\@file (\S+)$/) { $k = "file $1"; $s{$k} = ''; } elsif ($l =~ /^\@(lesson|task|starter|stdin|hints|solution|tests)$/) { $k = $1; $s{$k} = ''; } else { $s{$k} .= "$l\n"; } }
    for (grep { /^file / } keys %s) { $files{ substr $_, 5 } = delete $s{$_}; }
    s/\n+\z// for values %s;
    for (qw(lesson task solution tests hints)) { die "$no 缺 $_" unless ($s{$_} // '') =~ /\S/; }
    my @tests = map { $J->decode(Encode::encode_utf8($_)) } grep { /\S/ } split /\n/, $s{tests};
    push @out, { id => "code-$no", board => 'code', kind => '练习', title => $title, body => $s{lesson}, sort_order => $no + 0,
      meta => { stage => $stage, task => $s{task}, starter => $s{starter} // '', stdin => $s{stdin} // '',
        hints => [grep { /\S/ } split /\n/, $s{hints}], solution => $s{solution}, tests => \@tests, (%files ? (files => \%files) : ()) } };
  }
}

print $J->encode(\@out);
print STDERR scalar(@out), " lessons ok\n";
