
import React from 'react';
import { connect } from "react-redux";
import DataTable, { createTheme } from 'react-data-table-component';
import { store } from '../../redux/store';
import styles from './styles.module.css';
import Utils from '../../utils';
import Num from '../../components/hud/Num';
import { PlayFabClient } from 'playfab-sdk';
import { Link } from 'react-router-dom';
import hitbox from '../../assets/hitbox.svg';

const mapStateToProps = state => {
  return {
    user: state.logIn.user
  }
};

createTheme('hitbox', {
  text: {
    primary: '#1c1c28',
    secondary: '#5b5869',
    disabled: 'rgba(28, 28, 40, 0.3)',
  },
  background: {
    default: 'transparent',
  },
  divider: {
    default: '#f0e4c6',
  },
  sortFocus: {
    default: '#1c1c28',
  },
});

const tableStyles = {
  headCells: { style: { fontSize: '16px', color: '#5b5869' } },
  rows: { style: { fontSize: '18px', minHeight: '44px' } },
};

const number = name => row => row[name] === undefined ? '' : <Num>{row[name]}</Num>;

const columns = [
  {
    name: 'Name',
    selector: 'name',
    sortable: true
  },
  {
    name: 'Wins',
    selector: 'wins',
    cell: number('wins'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'wins')
  },
  {
    name: 'Kills',
    selector: 'kills',
    cell: number('kills'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'kills')
  },
  {
    name: 'Deaths',
    selector: 'deaths',
    cell: number('deaths'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'deaths')
  },
  {
    name: 'Losses',
    selector: 'losses',
    cell: number('losses'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'losses')
  },
  {
    name: 'Kill/Death',
    selector: 'killdeath',
    cell: number('killdeath'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'killdeath')
  },
  {
    name: 'Rank',
    selector: 'rank',
    cell: number('rank'),
    sortable: true,
    right: true,
    sortFunction: (rowA, rowB) => Utils.sortFunction(rowA, rowB, 'rank')
  }
];

class Leaderboard extends React.Component {
  constructor(props){
    super(props);
    this.getLeaderboard = this.getLeaderboard.bind(this);
    this.loadLeaderboards = this.loadLeaderboards.bind(this);
    this.state = {consolidatedLeaderboards: {}};
  }

  convertLeaderboardsToArray(){
    var leaderboardsArray = [];
    for (var key in this.state.consolidatedLeaderboards) {
      var value = this.state.consolidatedLeaderboards[key];
      value.killdeath = value.kills && value.deaths ? Math.round((value.kills / value.deaths) * 100) / 100 : undefined;
      leaderboardsArray.push(value);
    }
    return leaderboardsArray
  }

  getLeaderboard(name, callback){
    var transformation = (x) => x;
    return PlayFabClient.GetLeaderboard({
      MaxResultsCount: 100,
      StatisticName: name
    }, (error, l) => {
        var consolidatedLeaderboards = this.state.consolidatedLeaderboards;
        l.data.Leaderboard.forEach(row => {
          if(!consolidatedLeaderboards[row.PlayFabId]){
            consolidatedLeaderboards[row.PlayFabId] = {};
          }
          consolidatedLeaderboards[row.PlayFabId]['name'] = row.DisplayName ? row.DisplayName : row.PlayFabId;
          consolidatedLeaderboards[row.PlayFabId][name] = transformation(row.StatValue);
        })
        this.setState({consolidatedLeaderboards: consolidatedLeaderboards});
        callback();
    });
  }

  loadLeaderboards(){
    var state = store.getState();
    if(state.logIn.user?.loggedIn){
      this.getLeaderboard('wins', () => {
        this.getLeaderboard('losses', () => {
          this.getLeaderboard('kills', () => {
            this.getLeaderboard('deaths', () => {
              this.getLeaderboard('rank', () => {
                this.setState({leaderboardsArray:this.convertLeaderboardsToArray()});
              })
            })
          })
        })
      });
    }
  }

  componentDidMount() {
    this.loadLeaderboards();
  }

  renderTable() {
    if(!this.props.user?.loggedIn){
      return <p className={styles.message}>Log in to the game to see the leaderboard.</p>;
    }
    if(!this.state.leaderboardsArray){
      return <div className={styles.message}><div className="hb-spinner" /></div>;
    }
    return (
      <DataTable
        theme="hitbox"
        noHeader={true}
        customStyles={tableStyles}
        columns={columns}
        onRowClicked={this.props.click}
        data={this.state.leaderboardsArray}
        defaultSortField={'rank'}
        defaultSortAsc={false}
      />
    );
  }

  render() {
    return (
      <div className="hb-page">
        <header className="hb-page-header">
          <Link to="/"><img src={hitbox} alt="Hitbox" /></Link>
          <Link to="/" className="hb-button hb-button-primary">Play</Link>
        </header>
        <main className="hb-panel hb-page-body">
          <h1 className={styles.title}>Leaderboard</h1>
          {this.renderTable()}
        </main>
      </div>
    );
  }
}

export default connect(mapStateToProps, () => ({}))(Leaderboard);
