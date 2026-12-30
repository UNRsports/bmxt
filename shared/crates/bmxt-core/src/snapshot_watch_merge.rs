//! EN: Multi-capture order assembly for `snapshot -watch` (todo §43).
//! JA: `snapshot -watch` の複数取得からの順序組み立て（todo §43）。

use serde::Deserialize;
use std::collections::{BTreeSet, HashMap, HashSet};

pub const SNAPSHOT_WATCH_GAP_LINE: &str = crate::snapshot_spec::SNAPSHOT_GAP_LINE;

#[derive(Debug, Deserialize)]
struct MergeInput {
    #[serde(default)]
    archive: String,
    #[serde(default)]
    previous: String,
    #[serde(default)]
    current: String,
    #[serde(default)]
    captures: Vec<String>,
}

pub fn split_snapshot_watch_lines(text: &str) -> Vec<String> {
    if text.is_empty() {
        return Vec::new();
    }
    text.replace("\r\n", "\n")
        .split('\n')
        .map(|line| line.trim_end().to_string())
        .collect()
}

fn join_lines(lines: &[String]) -> String {
    lines.join("\n")
}

fn strip_empty_edges(lines: &[String]) -> Vec<String> {
    let mut start = 0usize;
    let mut end = lines.len();
    while start < end && lines[start].is_empty() {
        start += 1;
    }
    while end > start && lines[end - 1].is_empty() {
        end -= 1;
    }
    lines[start..end].to_vec()
}

fn lcp_all(captures: &[Vec<String>]) -> Vec<String> {
    if captures.is_empty() {
        return Vec::new();
    }
    let mut prefix = captures[0].clone();
    for capture in captures.iter().skip(1) {
        let mut matched = 0usize;
        let limit = prefix.len().min(capture.len());
        while matched < limit && prefix[matched] == capture[matched] {
            matched += 1;
        }
        prefix.truncate(matched);
    }
    while prefix.last().map(|line| line.is_empty()).unwrap_or(false) {
        prefix.pop();
    }
    prefix
}

fn is_subsequence(small: &[String], big: &[String]) -> bool {
    let mut index = 0usize;
    for line in big {
        if index < small.len() && small[index] == *line {
            index += 1;
        }
    }
    index == small.len()
}

fn anchors_of(lines: &[String]) -> Vec<String> {
    let mut counts: HashMap<&str, usize> = HashMap::new();
    for line in lines {
        *counts.entry(line.as_str()).or_insert(0) += 1;
    }
    let mut anchors = Vec::new();
    for line in lines {
        if counts.get(line.as_str()) == Some(&1) && line.trim().chars().count() >= 2 {
            anchors.push(line.clone());
        }
    }
    anchors
}

fn canonicalize_grown_lines(captures: &mut [Vec<String>]) {
    let mut owners: HashMap<String, HashSet<usize>> = HashMap::new();
    for (index, capture) in captures.iter().enumerate() {
        for line in capture {
            if line.chars().count() < 8 {
                continue;
            }
            owners.entry(line.clone()).or_default().insert(index);
        }
    }
    let mut keys: Vec<&String> = owners.keys().collect();
    keys.sort();
    let mut longest: HashMap<String, String> = HashMap::new();
    for (position, short) in keys.iter().enumerate() {
        let short_owners = &owners[*short];
        let mut best: &String = short;
        for candidate in keys.iter().skip(position + 1) {
            if !candidate.starts_with(short.as_str()) {
                break;
            }
            // Two lines shown together in one capture are separate lines.
            if !owners[*candidate].is_disjoint(short_owners) {
                continue;
            }
            if candidate.len() > best.len() {
                best = candidate;
            }
        }
        if best != *short {
            longest.insert((*short).clone(), best.clone());
        }
    }
    for capture in captures.iter_mut() {
        for line in capture.iter_mut() {
            if let Some(grown) = longest.get(line) {
                if grown != line {
                    *line = grown.clone();
                }
            }
        }
    }
}

struct Graph {
    out: Vec<HashSet<usize>>,
    inn: Vec<HashSet<usize>>,
    /// EN: A topological order of the graph. An edge never points backwards in it.
    rank: Vec<usize>,
}

impl Graph {
    fn new(count: usize) -> Self {
        Self {
            out: vec![HashSet::new(); count],
            inn: vec![HashSet::new(); count],
            rank: (0..count).collect(),
        }
    }

    fn reaches(&self, source: usize, dest: usize) -> bool {
        if source == dest {
            return true;
        }
        if self.rank[source] > self.rank[dest] {
            return false;
        }
        let limit = self.rank[dest];
        let mut stack = vec![source];
        let mut seen = HashSet::new();
        while let Some(node) = stack.pop() {
            if !seen.insert(node) {
                continue;
            }
            for next in &self.out[node] {
                if *next == dest {
                    return true;
                }
                if self.rank[*next] < limit {
                    stack.push(*next);
                }
            }
        }
        false
    }

    /// EN: Every node reachable from `start` along `edges`, including `start`.
    fn reachable(edges: &[HashSet<usize>], start: usize) -> Vec<bool> {
        let mut seen = vec![false; edges.len()];
        Self::extend_reachable(edges, &mut seen, start);
        seen
    }

    fn extend_reachable(edges: &[HashSet<usize>], seen: &mut [bool], start: usize) {
        if seen[start] {
            return;
        }
        let mut stack = vec![start];
        seen[start] = true;
        while let Some(node) = stack.pop() {
            for next in &edges[node] {
                if !seen[*next] {
                    seen[*next] = true;
                    stack.push(*next);
                }
            }
        }
    }

    /// EN: Move the nodes between `to` and `from` so that `from` comes before `to`.
    fn reorder(&mut self, from: usize, to: usize) {
        let low = self.rank[to];
        let high = self.rank[from];
        let mut forward: HashSet<usize> = HashSet::new();
        let mut stack = vec![to];
        forward.insert(to);
        while let Some(node) = stack.pop() {
            for next in &self.out[node] {
                if self.rank[*next] < high && forward.insert(*next) {
                    stack.push(*next);
                }
            }
        }
        let mut backward: HashSet<usize> = HashSet::new();
        let mut stack = vec![from];
        backward.insert(from);
        while let Some(node) = stack.pop() {
            for previous in &self.inn[node] {
                if self.rank[*previous] > low && backward.insert(*previous) {
                    stack.push(*previous);
                }
            }
        }
        let mut slots: Vec<usize> = forward
            .iter()
            .chain(backward.iter())
            .map(|node| self.rank[*node])
            .collect();
        slots.sort_unstable();
        let mut before: Vec<usize> = backward.into_iter().collect();
        before.sort_unstable_by_key(|node| self.rank[*node]);
        let mut after: Vec<usize> = forward.into_iter().collect();
        after.sort_unstable_by_key(|node| self.rank[*node]);
        for (slot, node) in slots.into_iter().zip(before.into_iter().chain(after)) {
            self.rank[node] = slot;
        }
    }

    fn add(&mut self, from: usize, to: usize) -> bool {
        if from == to || self.out[from].contains(&to) {
            return false;
        }
        if self.reaches(to, from) {
            return false;
        }
        if self.rank[from] > self.rank[to] {
            self.reorder(from, to);
        }
        self.out[from].insert(to);
        self.inn[to].insert(from);
        true
    }
}

/// EN: Where each anchor sits in each capture chain.
struct ChainPositions {
    /// EN: For each node, the (chain, position) pairs where it appears.
    of_node: Vec<Vec<(usize, usize)>>,
}

impl ChainPositions {
    fn new(chains: &[Vec<usize>], count: usize) -> Self {
        let mut of_node = vec![Vec::new(); count];
        for (chain_index, chain) in chains.iter().enumerate() {
            for (position, node) in chain.iter().enumerate() {
                of_node[*node].push((chain_index, position));
            }
        }
        Self { of_node }
    }

    fn at(&self, node: usize, chain: usize) -> Option<usize> {
        self.of_node[node]
            .iter()
            .find(|(index, _)| *index == chain)
            .map(|(_, position)| *position)
    }

    /// EN: True when some capture has `left` before `right` with anchors in between.
    fn split(&self, left: usize, right: usize) -> bool {
        self.of_node[left].iter().any(|(chain, left_at)| {
            self.at(right, *chain)
                .is_some_and(|right_at| right_at > left_at + 1)
        })
    }
}

fn lcs_all(captures: &[Vec<String>]) -> Vec<String> {
    if captures.is_empty() {
        return Vec::new();
    }
    let mut suffix = captures[0].clone();
    for capture in captures.iter().skip(1) {
        let mut matched = 0usize;
        let limit = suffix.len().min(capture.len());
        while matched < limit
            && suffix[suffix.len() - 1 - matched] == capture[capture.len() - 1 - matched]
        {
            matched += 1;
        }
        suffix.drain(..suffix.len() - matched);
    }
    suffix
}

fn is_link_line(line: &str) -> bool {
    line.trim().chars().count() >= 2
}

fn find_root(parents: &mut [usize], index: usize) -> usize {
    let mut root = index;
    while parents[root] != root {
        root = parents[root];
    }
    let mut cursor = index;
    while parents[cursor] != root {
        let next = parents[cursor];
        parents[cursor] = root;
        cursor = next;
    }
    root
}

/// EN: Group bodies that share at least one content line, in first-seen order.
/// Bodies without content lines are left out.
/// JA: 本文の行を 1 つでも共有する本文を、初出順にまとめる。本文の行が無いものは含めない。
fn linked_groups(bodies: &[Vec<String>]) -> Vec<Vec<usize>> {
    let mut parents: Vec<usize> = (0..bodies.len()).collect();
    let mut owner: HashMap<&str, usize> = HashMap::new();
    let mut has_content = vec![false; bodies.len()];
    for (index, body) in bodies.iter().enumerate() {
        for line in body {
            if !is_link_line(line) {
                continue;
            }
            has_content[index] = true;
            match owner.get(line.as_str()) {
                Some(&other) => {
                    let left = find_root(&mut parents, index);
                    let right = find_root(&mut parents, other);
                    if left < right {
                        parents[right] = left;
                    } else if right < left {
                        parents[left] = right;
                    }
                }
                None => {
                    owner.insert(line.as_str(), index);
                }
            }
        }
    }
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut slot_of: HashMap<usize, usize> = HashMap::new();
    for (index, content) in has_content.iter().enumerate() {
        if !content {
            continue;
        }
        let root = find_root(&mut parents, index);
        let slot = *slot_of.entry(root).or_insert_with(|| {
            groups.push(Vec::new());
            groups.len() - 1
        });
        groups[slot].push(index);
    }
    groups
}

/// EN: Keep each block of overlapping content together when blocks share only
/// the common tail. The relative order of the blocks is left as assembled.
/// JA: 共通の末尾だけを共有する塊は、それぞれの中身をひとまとまりに保つ。塊どうしの順序は組み立て結果のまま。
fn keep_blocks_together(
    order: Vec<usize>,
    bodies: &[Vec<String>],
    ids: &HashMap<String, usize>,
    graph: &Graph,
) -> Vec<usize> {
    let tail = lcs_all(bodies);
    if !tail.iter().any(|line| is_link_line(line)) {
        return order;
    }
    let tail_lines: HashSet<&str> = tail.iter().map(String::as_str).collect();
    let cores: Vec<Vec<String>> = bodies
        .iter()
        .map(|body| {
            body[..body.len() - tail.len()]
                .iter()
                .filter(|line| !tail_lines.contains(line.as_str()))
                .cloned()
                .collect()
        })
        .collect();
    let groups = linked_groups(&cores);
    if groups.len() < 2 {
        return order;
    }
    let mut block_of: HashMap<usize, usize> = HashMap::new();
    for (block, group) in groups.iter().enumerate() {
        for &index in group {
            for line in &cores[index] {
                if let Some(&id) = ids.get(line) {
                    block_of.insert(id, block);
                }
            }
        }
    }
    let mut block_order: Vec<usize> = Vec::new();
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); groups.len()];
    let mut rest: Vec<usize> = Vec::new();
    for &node in &order {
        match block_of.get(&node) {
            Some(&block) => {
                if members[block].is_empty() {
                    block_order.push(block);
                }
                members[block].push(node);
            }
            None => rest.push(node),
        }
    }
    let mut regrouped: Vec<usize> = Vec::with_capacity(order.len());
    for block in block_order {
        regrouped.extend(members[block].iter().copied());
    }
    regrouped.extend(rest);
    if regrouped == order {
        return order;
    }
    let mut position = vec![0usize; regrouped.len()];
    for (at, &node) in regrouped.iter().enumerate() {
        position[node] = at;
    }
    for (from, targets) in graph.out.iter().enumerate() {
        if targets.iter().any(|&to| position[to] < position[from]) {
            return order;
        }
    }
    regrouped
}

fn assemble_ordered_captures(captures: &[Vec<String>]) -> Vec<String> {
    if captures.is_empty() {
        return Vec::new();
    }
    if captures.len() == 1 {
        return captures[0].clone();
    }
    let chrome = lcp_all(captures);
    let mut bodies = Vec::new();
    for capture in captures {
        if capture.starts_with(&chrome) {
            bodies.push(capture[chrome.len()..].to_vec());
        } else {
            bodies.push(capture.clone());
        }
    }
    let chains: Vec<Vec<String>> = bodies.iter().map(|body| anchors_of(body)).collect();
    let mut ids: HashMap<String, usize> = HashMap::new();
    let mut nodes: Vec<String> = Vec::new();
    let mut id_chains: Vec<Vec<usize>> = Vec::new();
    let mut appear: HashMap<usize, usize> = HashMap::new();
    let mut succ_lines: HashMap<usize, HashSet<usize>> = HashMap::new();
    for chain in &chains {
        let mut id_chain = Vec::new();
        for line in chain {
            let id = if let Some(existing) = ids.get(line) {
                *existing
            } else {
                let next = nodes.len();
                ids.insert(line.clone(), next);
                nodes.push(line.clone());
                next
            };
            *appear.entry(id).or_insert(0) += 1;
            id_chain.push(id);
        }
        for pair in id_chain.windows(2) {
            succ_lines.entry(pair[0]).or_default().insert(pair[1]);
        }
        id_chains.push(id_chain);
    }
    if nodes.is_empty() {
        return chrome;
    }

    let mut consecutive: HashSet<(usize, usize)> = HashSet::new();
    for chain in &id_chains {
        for pair in chain.windows(2) {
            consecutive.insert((pair[0], pair[1]));
        }
    }
    let positions = ChainPositions::new(&id_chains, nodes.len());

    let mut confirmed: HashSet<(usize, usize)> = HashSet::new();
    for (left, right) in &consecutive {
        let unique_successor = succ_lines
            .get(left)
            .map(|set| set.len() == 1)
            .unwrap_or(false);
        if !positions.split(*left, *right)
            && unique_successor
            && appear.get(left).copied().unwrap_or(0) >= 2
            && appear.get(right).copied().unwrap_or(0) >= 2
        {
            confirmed.insert((*left, *right));
        }
    }

    for index in 1..bodies.len() {
        let previous = &bodies[index - 1];
        let current = &bodies[index];
        let previous_anchors = &id_chains[index - 1];
        let current_anchors = &id_chains[index];
        if previous_anchors.is_empty() || current_anchors.is_empty() {
            continue;
        }
        if current_anchors[current_anchors.len() - 1]
            != previous_anchors[previous_anchors.len() - 1]
        {
            continue;
        }
        if !current_anchors.contains(&previous_anchors[0])
            || current_anchors[0] == previous_anchors[0]
        {
            continue;
        }
        if !is_subsequence(previous, current) {
            continue;
        }
        let target = &nodes[previous_anchors[0]];
        let mut prefix_len = 0usize;
        for line in current {
            if line == target {
                break;
            }
            prefix_len += 1;
        }
        if prefix_len == 0 || current.len() - previous.len() != prefix_len {
            continue;
        }
        let mut sequence = Vec::new();
        let current_set: HashSet<usize> = current_anchors.iter().copied().collect();
        for line in current.iter().take(prefix_len) {
            if let Some(id) = ids.get(line) {
                if current_set.contains(id) {
                    sequence.push(*id);
                }
            }
        }
        sequence.push(previous_anchors[0]);
        for pair in sequence.windows(2) {
            if !positions.split(pair[0], pair[1]) {
                confirmed.insert((pair[0], pair[1]));
            }
        }
    }

    let mut scroll_edges: Vec<(usize, usize)> = Vec::new();
    let mut frontier: Option<usize> = None;
    let mut previous_chain: Vec<usize> = Vec::new();
    for chain in &id_chains {
        if chain.is_empty() {
            continue;
        }
        if frontier.is_none() {
            frontier = Some(chain[0]);
            previous_chain = chain.clone();
            continue;
        }
        let previous_set: HashSet<usize> = previous_chain.iter().copied().collect();
        let suffix_kept = chain[chain.len() - 1] == previous_chain[previous_chain.len() - 1];
        if suffix_kept && !previous_set.contains(&chain[0]) {
            let mut new_prefix = Vec::new();
            let mut previous_seen = None;
            for node in chain {
                if previous_set.contains(node) {
                    previous_seen = Some(*node);
                    break;
                }
                new_prefix.push(*node);
            }
            if let (Some(last_new), Some(seen)) = (new_prefix.last().copied(), previous_seen) {
                if consecutive.contains(&(last_new, seen)) && !positions.split(last_new, seen) {
                    confirmed.insert((last_new, seen));
                }
            }
            if let Some(frontier_node) = frontier {
                for node in &new_prefix {
                    scroll_edges.push((*node, frontier_node));
                }
            }
            frontier = Some(chain[0]);
        } else if suffix_kept && !previous_chain.is_empty() && !chain.contains(&previous_chain[0]) {
            scroll_edges.push((previous_chain[0], chain[0]));
        }
        previous_chain = chain.clone();
    }

    let mut changed = true;
    while changed {
        changed = false;
        let mut confirmed_preds: HashMap<usize, HashSet<usize>> = HashMap::new();
        for (left, right) in &confirmed {
            confirmed_preds.entry(*right).or_default().insert(*left);
        }
        let snapshot: Vec<(usize, usize)> = confirmed.iter().copied().collect();
        for (left, right) in snapshot {
            if let Some(preds) = confirmed_preds.get(&right) {
                if preds.iter().any(|pred| *pred != left) {
                    confirmed.remove(&(left, right));
                    changed = true;
                }
            }
        }
    }

    let mut capture_pred: HashMap<usize, HashSet<usize>> = HashMap::new();
    let mut capture_succ: HashMap<usize, HashSet<usize>> = HashMap::new();
    for chain in &id_chains {
        for pair in chain.windows(2) {
            capture_succ.entry(pair[0]).or_default().insert(pair[1]);
            capture_pred.entry(pair[1]).or_default().insert(pair[0]);
        }
    }

    let mut graph = Graph::new(nodes.len());
    for chain in &id_chains {
        for pair in chain.windows(2) {
            graph.add(pair[0], pair[1]);
        }
    }
    for (from, to) in &scroll_edges {
        graph.add(*from, *to);
    }
    for (from, to) in &confirmed {
        graph.add(*from, *to);
    }

    let mut confirmed_succ: HashMap<usize, HashSet<usize>> = HashMap::new();
    let mut confirmed_pred: HashMap<usize, HashSet<usize>> = HashMap::new();
    for (left, right) in &confirmed {
        confirmed_succ.entry(*left).or_default().insert(*right);
        confirmed_pred.entry(*right).or_default().insert(*left);
    }
    let mut confirmed_starts = Vec::new();
    let mut started: HashSet<usize> = HashSet::new();
    for (left, _) in &confirmed {
        if !confirmed_pred.contains_key(left) && started.insert(*left) {
            confirmed_starts.push(*left);
        }
    }
    let mut confirmed_chains: Vec<Vec<usize>> = Vec::new();
    for start_seed in confirmed_starts {
        let mut start = start_seed;
        let mut guard = 0usize;
        while capture_pred.get(&start).map(|set| set.len()).unwrap_or(0) == 1 && guard < 500 {
            let pred = *capture_pred
                .get(&start)
                .and_then(|set| set.iter().next())
                .unwrap();
            if capture_succ.get(&pred).map(|set| set.len()).unwrap_or(0) != 1 {
                break;
            }
            start = pred;
            guard += 1;
        }
        let mut chain = vec![start];
        let mut in_chain: HashSet<usize> = HashSet::from([start]);
        let mut current = start;
        guard = 0;
        while guard < 1000 {
            let mut next = None;
            if confirmed_succ
                .get(&current)
                .map(|set| set.len())
                .unwrap_or(0)
                == 1
            {
                next = confirmed_succ
                    .get(&current)
                    .and_then(|set| set.iter().next())
                    .copied();
            } else if capture_succ.get(&current).map(|set| set.len()).unwrap_or(0) == 1 {
                let candidate = *capture_succ
                    .get(&current)
                    .and_then(|set| set.iter().next())
                    .unwrap();
                if capture_pred
                    .get(&candidate)
                    .map(|set| set.len())
                    .unwrap_or(0)
                    == 1
                {
                    next = Some(candidate);
                }
            }
            match next {
                Some(node) if in_chain.insert(node) => {
                    chain.push(node);
                    current = node;
                }
                _ => break,
            }
            guard += 1;
        }
        if chain.len() >= 2 {
            confirmed_chains.push(chain);
        }
    }

    for _ in 0..8 {
        let mut added = false;
        for chain in &confirmed_chains {
            let start = chain[0];
            let end = chain[chain.len() - 1];
            let members: HashSet<usize> = chain.iter().copied().collect();
            let mut before_start = Graph::reachable(&graph.inn, start);
            let mut after_end = Graph::reachable(&graph.out, end);
            let mut before_end = Graph::reachable(&graph.inn, end);
            let mut after_start = Graph::reachable(&graph.out, start);
            let start_before_end = after_start[end];
            for node in 0..nodes.len() {
                if members.contains(&node) || before_start[node] || after_end[node] {
                    continue;
                }
                let mut side: Option<&str> = None;
                for (chain_index, node_at) in &positions.of_node[node] {
                    if let Some(start_at) = positions.at(start, *chain_index) {
                        side = Some(if *node_at < start_at {
                            "before"
                        } else {
                            "after"
                        });
                        break;
                    }
                    if let Some(end_at) = positions.at(end, *chain_index) {
                        side = Some(if *node_at < end_at { "before" } else { "after" });
                        break;
                    }
                }
                let put_after = if side == Some("after") {
                    true
                } else if side == Some("before") || before_end[node] {
                    false
                } else if after_start[node] {
                    true
                } else {
                    continue;
                };
                if put_after {
                    if graph.add(end, node) {
                        added = true;
                        Graph::extend_reachable(&graph.out, &mut after_end, node);
                        if start_before_end {
                            Graph::extend_reachable(&graph.out, &mut after_start, node);
                        }
                    }
                } else if graph.add(node, start) {
                    added = true;
                    Graph::extend_reachable(&graph.inn, &mut before_start, node);
                    if start_before_end {
                        Graph::extend_reachable(&graph.inn, &mut before_end, node);
                    }
                }
            }
        }
        if !added {
            break;
        }
    }

    let mut run_len = vec![0usize; nodes.len()];
    for chain in &id_chains {
        for (index, node) in chain.iter().enumerate() {
            let length = chain.len() - index;
            if length > run_len[*node] {
                run_len[*node] = length;
            }
        }
    }
    let mut indegree: Vec<usize> = graph.inn.iter().map(|set| set.len()).collect();
    let mut priority: Vec<usize> = (0..nodes.len()).collect();
    priority.sort_by(|left, right| {
        run_len[*right]
            .cmp(&run_len[*left])
            .then(nodes[*left].cmp(&nodes[*right]))
    });
    let mut priority_of = vec![0usize; nodes.len()];
    for (slot, node) in priority.iter().enumerate() {
        priority_of[*node] = slot;
    }
    let mut ready: BTreeSet<usize> = (0..nodes.len())
        .filter(|node| indegree[*node] == 0)
        .map(|node| priority_of[node])
        .collect();
    let mut order = Vec::with_capacity(nodes.len());
    let mut last: Option<usize> = None;
    while let Some(&first) = ready.first() {
        let mut pick = first;
        if let Some(previous) = last {
            let successor = graph.out[previous]
                .iter()
                .map(|node| priority_of[*node])
                .filter(|slot| ready.contains(slot))
                .min();
            if let Some(slot) = successor {
                pick = slot;
            }
        }
        ready.remove(&pick);
        let chosen = priority[pick];
        order.push(chosen);
        last = Some(chosen);
        let successors: Vec<usize> = graph.out[chosen].iter().copied().collect();
        for successor in successors {
            indegree[successor] -= 1;
            if indegree[successor] == 0 {
                ready.insert(priority_of[successor]);
            }
        }
    }
    if order.len() < nodes.len() {
        let seen: HashSet<usize> = order.iter().copied().collect();
        for node in 0..nodes.len() {
            if !seen.contains(&node) {
                order.push(node);
            }
        }
    }

    let order = keep_blocks_together(order, &bodies, &ids, &graph);
    let ordered: Vec<String> = order.iter().map(|node| nodes[*node].clone()).collect();
    let mut order_index: HashMap<String, usize> = HashMap::new();
    for (index, line) in ordered.iter().enumerate() {
        order_index.insert(line.clone(), index);
    }

    let body_positions: Vec<HashMap<&str, usize>> = bodies
        .iter()
        .map(|body| {
            let mut at = HashMap::new();
            for (index, line) in body.iter().enumerate() {
                at.entry(line.as_str()).or_insert(index);
            }
            at
        })
        .collect();

    let mut output = chrome;
    if let Some(first) = ordered.first() {
        let mut best: Option<Vec<String>> = None;
        for body in &bodies {
            if let Some(index) = body.iter().position(|line| line == first) {
                let segment = body[..index].to_vec();
                if best
                    .as_ref()
                    .map(|item| segment.len() > item.len())
                    .unwrap_or(true)
                {
                    best = Some(segment);
                }
            }
        }
        if let Some(segment) = best {
            output.extend(segment);
        }
    }
    for pair in ordered.windows(2) {
        let left = &pair[0];
        let right = &pair[1];
        let left_index = order_index[left];
        let right_index = order_index[right];
        let mut best: Option<&[String]> = None;
        for (body, at) in bodies.iter().zip(&body_positions) {
            let left_at = at.get(left.as_str()).copied();
            let right_at = at.get(right.as_str()).copied();
            let (Some(start), Some(end)) = (left_at, right_at) else {
                continue;
            };
            if start >= end {
                continue;
            }
            let segment = &body[start..end];
            let mut blocked = false;
            for line in segment.iter().skip(1) {
                if let Some(index) = order_index.get(line) {
                    if *index <= left_index || *index >= right_index {
                        blocked = true;
                        break;
                    }
                }
            }
            if blocked {
                continue;
            }
            if best.map(|item| segment.len() > item.len()).unwrap_or(true) {
                best = Some(segment);
            }
        }
        if let Some(segment) = best {
            output.extend_from_slice(segment);
            continue;
        }
        let mut local: Option<&[String]> = None;
        for (body, at) in bodies.iter().zip(&body_positions) {
            let Some(start) = at.get(left.as_str()).copied() else {
                continue;
            };
            let mut end = start + 1;
            while end < body.len() && !order_index.contains_key(&body[end]) {
                end += 1;
            }
            let segment = &body[start..end];
            if local.map(|item| segment.len() > item.len()).unwrap_or(true) {
                local = Some(segment);
            }
        }
        if let Some(segment) = local {
            output.extend_from_slice(segment);
        } else {
            output.push(left.clone());
        }
    }
    if let Some(last_line) = ordered.last() {
        let mut best: Option<Vec<String>> = None;
        for body in &bodies {
            if let Some(index) = body.iter().position(|line| line == last_line) {
                let segment = body[index..].to_vec();
                if best
                    .as_ref()
                    .map(|item| segment.len() > item.len())
                    .unwrap_or(true)
                {
                    best = Some(segment);
                }
            }
        }
        if let Some(segment) = best {
            output.extend(segment);
        } else {
            output.push(last_line.clone());
        }
    }
    output
}

/// EN: Lines in order with constant-time insertion after a known line.
struct LineList {
    lines: Vec<String>,
    next: Vec<Option<usize>>,
    head: Option<usize>,
    first_of: HashMap<String, usize>,
}

impl LineList {
    fn new(lines: Vec<String>) -> Self {
        let count = lines.len();
        let next = (0..count)
            .map(|index| (index + 1 < count).then_some(index + 1))
            .collect();
        let mut first_of = HashMap::with_capacity(count);
        for (index, line) in lines.iter().enumerate() {
            first_of.entry(line.clone()).or_insert(index);
        }
        Self {
            lines,
            next,
            head: (count > 0).then_some(0),
            first_of,
        }
    }

    fn insert_after(&mut self, neighbor: Option<usize>, line: &str) -> usize {
        let index = self.lines.len();
        self.lines.push(line.to_string());
        match neighbor {
            Some(at) => {
                self.next.push(self.next[at]);
                self.next[at] = Some(index);
            }
            None => {
                self.next.push(self.head);
                self.head = Some(index);
            }
        }
        self.first_of.entry(line.to_string()).or_insert(index);
        index
    }

    fn into_lines(mut self) -> Vec<String> {
        let mut output = Vec::with_capacity(self.lines.len());
        let mut cursor = self.head;
        while let Some(index) = cursor {
            output.push(std::mem::take(&mut self.lines[index]));
            cursor = self.next[index];
        }
        output
    }
}

fn retain_archive_lines(assembled: Vec<String>, archive: &[String]) -> Vec<String> {
    if archive.is_empty() {
        return assembled;
    }
    let mut output = LineList::new(assembled);
    let mut previous_kept: Option<usize> = None;
    let mut pending_gap = false;
    for line in archive {
        if line == SNAPSHOT_WATCH_GAP_LINE {
            pending_gap = true;
            continue;
        }
        if pending_gap {
            pending_gap = false;
            // Keep an older gap only where archive-only lines follow it.
            if !output.first_of.contains_key(line)
                && !output.first_of.contains_key(SNAPSHOT_WATCH_GAP_LINE)
            {
                if let Some(neighbor) = previous_kept {
                    previous_kept =
                        Some(output.insert_after(Some(neighbor), SNAPSHOT_WATCH_GAP_LINE));
                }
            }
        }
        if let Some(at) = output.first_of.get(line) {
            previous_kept = Some(*at);
            continue;
        }
        previous_kept = Some(output.insert_after(previous_kept, line));
    }
    output.into_lines()
}

/// EN: Assemble each group of overlapping captures, then join groups with a gap.
/// JA: 重なりのある取得をまとめて組み立て、まとまりどうしは gap でつなぐ。
fn assemble_linked_captures(captures: &[Vec<String>]) -> Vec<String> {
    if captures.len() < 2 {
        return assemble_ordered_captures(captures);
    }
    let chrome = lcp_all(captures);
    let bodies: Vec<Vec<String>> = captures
        .iter()
        .map(|capture| capture[chrome.len()..].to_vec())
        .collect();
    let groups = linked_groups(&bodies);
    if groups.len() < 2 {
        return assemble_ordered_captures(captures);
    }
    let mut output = chrome.clone();
    for (position, group) in groups.iter().enumerate() {
        if position > 0 {
            output.push(SNAPSHOT_WATCH_GAP_LINE.to_string());
        }
        let members: Vec<Vec<String>> = group.iter().map(|&index| bodies[index].clone()).collect();
        output.extend(assemble_ordered_captures(&members));
    }
    output
}

/// EN: Assemble captures into one ordered archive without shrinking retained lines.
/// JA: 取得を 1 本の順序付きアーカイブへ組み立て、保持行は減らさない。
pub fn assemble_snapshot_watch_captures(archive: &str, captures: &[String]) -> String {
    let mut archive_lines = strip_empty_edges(&split_snapshot_watch_lines(archive));
    let mut prepared: Vec<Vec<String>> = Vec::new();
    for text in captures {
        let lines = split_snapshot_watch_lines(text);
        // An archive fed back as a capture keeps its earlier gaps as separate parts.
        for part in lines.split(|line| line == SNAPSHOT_WATCH_GAP_LINE) {
            let trimmed = strip_empty_edges(part);
            if !trimmed.is_empty() {
                prepared.push(trimmed);
            }
        }
    }
    let mut growth_source = prepared.clone();
    growth_source.push(archive_lines.clone());
    canonicalize_grown_lines(&mut growth_source);
    if let Some(canonical_archive) = growth_source.last() {
        archive_lines = canonical_archive.clone();
    }
    growth_source.pop();
    prepared = growth_source;
    if prepared.is_empty() {
        return join_lines(&archive_lines);
    }
    let assembled = assemble_linked_captures(&prepared);
    join_lines(&retain_archive_lines(assembled, &archive_lines))
}

/// EN: Merge the latest full-page text into the URL archive without shrinking it.
/// JA: 最新の全文を、アーカイブを縮めずに統合する。
pub fn merge_snapshot_watch_text(archive: &str, previous: &str, current: &str) -> String {
    let mut captures = Vec::new();
    if !archive.is_empty() {
        captures.push(archive.to_string());
    }
    if !previous.is_empty() && previous != archive {
        captures.push(previous.to_string());
    }
    if !current.is_empty() {
        captures.push(current.to_string());
    }
    assemble_snapshot_watch_captures(archive, &captures)
}

pub fn merge_snapshot_watch_json(payload_json: &str) -> String {
    let parsed: MergeInput = match serde_json::from_str(payload_json) {
        Ok(value) => value,
        Err(_) => {
            return String::new();
        }
    };
    if !parsed.captures.is_empty() {
        return assemble_snapshot_watch_captures(&parsed.archive, &parsed.captures);
    }
    merge_snapshot_watch_text(&parsed.archive, &parsed.previous, &parsed.current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_after_downward_scroll() {
        let merged = merge_snapshot_watch_text(
            "alpha\nbravo\ncharlie",
            "alpha\nbravo\ncharlie",
            "bravo\ncharlie\ndelta",
        );
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn prepends_when_scrolling_up() {
        let merged =
            merge_snapshot_watch_text("charlie\ndelta", "charlie\ndelta", "alpha\nbravo\ncharlie");
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn inserts_in_the_middle_from_context() {
        let merged = merge_snapshot_watch_text(
            "alpha\nbravo\ndelta",
            "alpha\nbravo\ndelta",
            "alpha\nbravo\ncharlie\ndelta",
        );
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn replaces_a_streaming_last_line() {
        let merged = merge_snapshot_watch_text(
            "user asks\npartial reply",
            "user asks\npartial reply",
            "user asks\npartial reply grows",
        );
        assert_eq!(merged, "user asks\npartial reply grows");
    }

    #[test]
    fn keeps_lines_that_left_the_dom() {
        let merged = merge_snapshot_watch_text(
            "msg1\nmsg2\nmsg3\nmsg4",
            "msg1\nmsg2\nmsg3\nmsg4",
            "msg3\nmsg4\nmsg5",
        );
        assert_eq!(merged, "msg1\nmsg2\nmsg3\nmsg4\nmsg5");
    }

    #[test]
    fn inserts_gap_when_there_is_no_overlap() {
        let merged = merge_snapshot_watch_text("alpha\nbravo", "alpha\nbravo", "zulu\nyankee");
        assert_eq!(
            merged,
            format!("alpha\nbravo\n{SNAPSHOT_WATCH_GAP_LINE}\nzulu\nyankee")
        );
    }

    #[test]
    fn one_unrelated_capture_keeps_overlapping_captures_merged() {
        let captures = vec![
            "m09\nm10\nm11".to_string(),
            "m07\nm08\nm09".to_string(),
            "m01\nm02\nm03".to_string(),
        ];
        let merged = assemble_snapshot_watch_captures("", &captures);
        assert_eq!(
            merged,
            format!("m07\nm08\nm09\nm10\nm11\n{SNAPSHOT_WATCH_GAP_LINE}\nm01\nm02\nm03")
        );
    }

    #[test]
    fn blocks_sharing_only_the_tail_stay_together() {
        let window = |lines: &[&str]| format!("side\n{}\ncomposer", lines.join("\n"));
        let captures = vec![
            window(&["m09", "m10", "m11", "m12"]),
            window(&["m01", "m02", "m03", "m04"]),
            window(&["m03", "m04", "m05", "m06"]),
        ];
        let merged = assemble_snapshot_watch_captures("", &captures);
        assert_eq!(
            merged,
            "side\nm01\nm02\nm03\nm04\nm05\nm06\nm09\nm10\nm11\nm12\ncomposer"
        );
    }

    #[test]
    fn keeps_prefix_lines_shown_together() {
        let captures = vec![
            "project-bmxt\nproject-bmxt.md\nbody".to_string(),
            "project-bmxt\nproject-bmxt.md\nbody\nmore".to_string(),
        ];
        let merged = assemble_snapshot_watch_captures("", &captures);
        assert_eq!(merged, "project-bmxt\nproject-bmxt.md\nbody\nmore");
    }

    #[test]
    fn identical_current_leaves_archive() {
        let merged =
            merge_snapshot_watch_text("alpha\nbravo\ncharlie", "bravo\ncharlie", "bravo\ncharlie");
        assert_eq!(merged, "alpha\nbravo\ncharlie");
    }

    #[test]
    fn empty_archive_takes_current() {
        let merged = merge_snapshot_watch_text("", "", "hello\nworld");
        assert_eq!(merged, "hello\nworld");
    }

    #[test]
    fn restores_order_when_scroll_back_keeps_the_latest_tail() {
        let chrome = "sidebar\nchat";
        let first = format!("{chrome}\nold one\nold two\nlatest");
        let tail = format!("{chrome}\nlatest");
        let middle = format!("{chrome}\nold two\nlatest");
        let top = format!("{chrome}\nold one\nlatest");
        let merged = assemble_snapshot_watch_captures("", &[first, tail, middle, top]);
        assert_eq!(merged, format!("{chrome}\nold one\nold two\nlatest"));
    }

    #[test]
    fn does_not_duplicate_a_turn_that_reappears() {
        let captures = vec![
            "head\nkeep\nlater\ntail".to_string(),
            "head\nlater\ntail".to_string(),
            "head\nkeep\nlater\ntail".to_string(),
        ];
        let merged = assemble_snapshot_watch_captures("", &captures);
        assert_eq!(merged, "head\nkeep\nlater\ntail");
        assert_eq!(merged.matches("keep").count(), 1);
    }

    #[test]
    fn captures_json_rebuilds_order_without_trusting_archive() {
        let payload = serde_json::json!({
            "archive": "latest\nold two\nold one\nsidebar\nchat",
            "previous": "sidebar\nchat\nold two\nlatest",
            "current": "sidebar\nchat\nold one\nlatest",
            "captures": [
                "sidebar\nchat\nold one\nold two\nlatest",
                "sidebar\nchat\nlatest",
                "sidebar\nchat\nold two\nlatest",
                "sidebar\nchat\nold one\nlatest"
            ]
        });
        let merged = merge_snapshot_watch_json(&payload.to_string());
        assert_eq!(merged, "sidebar\nchat\nold one\nold two\nlatest");
    }
}
