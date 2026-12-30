import datetime
import os

PAPERS = (
    (
        "Time, Clocks, and the Ordering of Events in a Distributed System",
        "https://lamport.azurewebsites.net/pubs/time-clocks.pdf",
    ),
    (
        "Dynamo: Amazon's Highly Available Key-value Store",
        "https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf",
    ),
    (
        "Out of the Tar Pit",
        "https://curtclifton.net/papers/MoseleyMarks06a.pdf",
    ),
    (
        "The UNIX Time-Sharing System",
        "https://people.eecs.berkeley.edu/~brewer/cs262/unix.pdf",
    ),
    (
        "Skip Lists: A Probabilistic Alternative to Balanced Trees",
        "https://www.cs.umd.edu/~pugh/skiplists.pdf",
    ),
    (
        "MapReduce: Simplified Data Processing on Large Clusters",
        "https://research.google.com/archive/mapreduce-osdi04.pdf",
    ),
    (
        "Reflections on Trusting Trust",
        "https://www.cs.cmu.edu/~rdriley/487/papers/Thompson_1984_ReflectionsonTrustingTrust.pdf",
    ),
    (
        "End-to-End Arguments in System Design",
        "https://web.mit.edu/Saltzer/www/publications/endtoend/endtoend.pdf",
    ),
    (
        "The Google File System",
        "https://research.google.com/archive/gfs-sosp2003.pdf",
    ),
    (
        "Why Functional Programming Matters",
        "https://www.cse.chalmers.se/~rjmh/Papers/whyfp.pdf",
    ),
    (
        "Paxos Made Simple",
        "https://lamport.azurewebsites.net/pubs/paxos-simple.pdf",
    ),
    (
        "Hints for Computer System Design",
        "https://www.microsoft.com/en-us/research/wp-content/uploads/2016/02/acrobat-17.pdf",
    ),
    (
        "Bigtable: A Distributed Storage System for Structured Data",
        "https://research.google.com/archive/bigtable-osdi06.pdf",
    ),
    (
        "New Directions in Cryptography",
        "https://www-ee.stanford.edu/~hellman/publications/24.pdf",
    ),
    (
        "Chord: A Scalable Peer-to-peer Lookup Service for Internet Applications",
        "https://pdos.csail.mit.edu/papers/chord:sigcomm01/chord_sigcomm.pdf",
    ),
    (
        "The Tail at Scale",
        "https://www.barroso.org/publications/TheTailAtScale.pdf",
    ),
    (
        "The Byzantine Generals Problem",
        "https://lamport.azurewebsites.net/pubs/byz.pdf",
    ),
    (
        "Crash-Only Software",
        "https://www.usenix.org/legacy/events/hotos03/tech/full_papers/candea/candea.pdf",
    ),
    (
        "A Mathematical Theory of Communication",
        "https://people.math.harvard.edu/~ctm/home/text/others/shannon/entropy/entropy.pdf",
    ),
    (
        "ZooKeeper: Wait-free Coordination for Internet-scale Systems",
        "https://www.usenix.org/legacy/event/atc10/tech/full_papers/Hunt.pdf",
    ),
    (
        "Recursive Functions of Symbolic Expressions and Their Computation by Machine, Part I",
        "https://www-formal.stanford.edu/jmc/recursive.pdf",
    ),
    (
        "Spanner: Google's Globally-Distributed Database",
        "https://research.google.com/archive/spanner-osdi2012.pdf",
    ),
    (
        "Consistent Hashing and Random Trees",
        "https://www.cs.princeton.edu/courses/archive/fall09/cos518/papers/chash.pdf",
    ),
    (
        "Simple Testing Can Prevent Most Critical Failures",
        "https://www.usenix.org/system/files/conference/osdi14/osdi14-paper-yuan.pdf",
    ),
    (
        "Impossibility of Distributed Consensus with One Faulty Process",
        "https://groups.csail.mit.edu/tds/papers/Lynch/jacm85.pdf",
    ),
    (
        "The Chubby Lock Service for Loosely-Coupled Distributed Systems",
        "https://research.google.com/archive/chubby-osdi06.pdf",
    ),
    (
        "Immutability Changes Everything",
        "https://www.cidrdb.org/cidr2015/Papers/CIDR15_Paper16.pdf",
    ),
    (
        "Harvest, Yield, and Scalable Tolerant Systems",
        "https://s3.amazonaws.com/systemsandpapers/papers/FOX_Brewer_99-Harvest_Yield_and_Scalable_Tolerant_Systems.pdf",
    ),
    (
        "Large-scale Cluster Management at Google with Borg",
        "https://research.google.com/pubs/archive/43438.pdf",
    ),
    (
        "The Part-Time Parliament",
        "https://lamport.azurewebsites.net/pubs/lamport-paxos.pdf",
    ),
    (
        "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure",
        "https://research.google.com/archive/papers/dapper-2010-1.pdf",
    ),
    (
        "There Is More Consensus in Egalitarian Parliaments",
        "https://www.cs.cmu.edu/~dga/papers/epaxos-sosp2013.pdf",
    ),
    (
        "Paxos Made Moderately Complex",
        "https://www.cs.cornell.edu/home/rvr/Paxos/paxos.pdf",
    ),
    (
        "Practical Byzantine Fault Tolerance and Proactive Recovery",
        "https://www.microsoft.com/en-us/research/wp-content/uploads/2017/01/p398-castro-bft-tocs.pdf",
    ),
)


def paper_row(date):
    title, url = PAPERS[date.toordinal() % len(PAPERS)]
    return {
        "source": "papers_we_love",
        "url": url,
        "title": title,
        "date": date.isoformat(),
        "rank": 1,
    }


def main():
    from dotenv import load_dotenv
    from supabase import create_client

    today = datetime.datetime.now(datetime.UTC).date()

    load_dotenv()
    client = create_client(os.environ["SUPABASE_URL"], os.environ["SUPABASE_SERVICE_KEY"])
    client.table("content_items").upsert(
        paper_row(today), on_conflict="source,date,rank", ignore_duplicates=True
    ).execute()
    print("saved")


if __name__ == "__main__":
    main()
